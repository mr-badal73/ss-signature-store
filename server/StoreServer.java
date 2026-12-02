import com.sun.net.httpserver.Headers;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import java.io.*;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.*;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;

/** Java 17+ dependency-free backend for the S&S Signature local shop. */
public final class StoreServer {
    static final Path ROOT = Path.of(".").toAbsolutePath().normalize();
    static final Path PUBLIC = ROOT.resolve("public");
    static final Path DATA = Path.of(System.getenv().getOrDefault("DATA_DIR", ROOT.resolve("data").toString())).toAbsolutePath().normalize();
    static final Path UPLOADS = Path.of(System.getenv().getOrDefault("UPLOADS_DIR", ROOT.resolve("uploads").toString())).toAbsolutePath().normalize();
    static final Path PRODUCTS = DATA.resolve("products.json"), ORDERS = DATA.resolve("orders.json"), SITE_IMAGES = DATA.resolve("site-images.json"), CUSTOMERS = DATA.resolve("customers.json");
    static final int MAX_BODY = 12 * 1024 * 1024, MAX_UPLOAD = 8 * 1024 * 1024;
    static final String HOST = System.getenv().getOrDefault("HOST", "127.0.0.1");
    static final int PORT = Integer.parseInt(System.getenv().getOrDefault("PORT", "8000"));
    static final String ADMIN_PASSWORD = System.getenv().getOrDefault("ADMIN_PASSWORD", "signature123");
    static final Object LOCK = new Object();
    static final SecureRandom RANDOM = new SecureRandom();
    static final Map<String, Session> SESSIONS = new ConcurrentHashMap<>();
    static final Map<String, CustomerSession> CUSTOMER_SESSIONS = new ConcurrentHashMap<>();
    static final List<String> ORDER_STATUSES = List.of("New", "Processing", "Shipped", "Delivered", "Cancelled");
    static final Map<String, String> DEFAULT_SITE_IMAGES = Map.of(
        "hero", "https://images.unsplash.com/photo-1529139574466-a303027c1d8b?auto=format&fit=crop&w=2200&q=90",
        "women", "https://images.unsplash.com/photo-1525507119028-ed4c629a60a3?auto=format&fit=crop&w=1400&q=85",
        "men", "https://images.unsplash.com/photo-1617137968427-85924c800a22?auto=format&fit=crop&w=1400&q=85",
        "story", "https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=1200&q=85"
    );
    record Session(long expiresAt) {}
    record CustomerSession(String customerId, long expiresAt) {}

    public static void main(String[] args) throws Exception {
        if (!isLocalPreview() && (ADMIN_PASSWORD.equals("signature123") || ADMIN_PASSWORD.length() < 14)) {
            throw new IllegalStateException("Set a unique ADMIN_PASSWORD of at least 14 characters before public hosting.");
        }
        Files.createDirectories(DATA); Files.createDirectories(UPLOADS);
        synchronized (LOCK) {
            if (!Files.exists(PRODUCTS)) writeJson(PRODUCTS, List.of());
            if (!Files.exists(ORDERS)) writeJson(ORDERS, List.of());
            if (!Files.exists(SITE_IMAGES)) writeJson(SITE_IMAGES, DEFAULT_SITE_IMAGES);
            if (!Files.exists(CUSTOMERS)) writeJson(CUSTOMERS, List.of());
        }
        HttpServer http = HttpServer.create(new InetSocketAddress(HOST, PORT), 0);
        http.createContext("/", StoreServer::handle);
        http.setExecutor(Executors.newCachedThreadPool());
        http.start();
        System.out.println("S&S Signature Java server is ready at http://" + HOST + ":" + PORT);
        System.out.println("Private admin studio: http://127.0.0.1:" + PORT + "/admin");
        if (ADMIN_PASSWORD.equals("signature123")) System.out.println("Local preview admin password is still the default. Set ADMIN_PASSWORD before public hosting.");
    }

    static void handle(HttpExchange x) throws IOException {
        try {
            x.getResponseHeaders().set("X-Content-Type-Options", "nosniff");
            x.getResponseHeaders().set("Referrer-Policy", "strict-origin-when-cross-origin");
            String method = x.getRequestMethod();
            String path = decode(x.getRequestURI().getPath());
            if (method.equals("GET") || method.equals("HEAD")) { get(x, path); return; }
            if (!originAllowed(x)) { json(x, 403, Map.of("error", "Request origin could not be verified.")); return; }
            if (method.equals("DELETE")) { delete(x, path); return; }
            Map<String,Object> body;
            try { body = readBody(x); } catch (IllegalArgumentException e) { json(x, 400, Map.of("error", e.getMessage())); return; }
            if (method.equals("POST")) { post(x, path, body); return; }
            if (method.equals("PATCH")) { patch(x, path, body); return; }
            json(x, 405, Map.of("error", "Method not allowed."));
        } catch (Throwable e) {
            e.printStackTrace(System.err);
            if (x.getResponseCode() < 0) json(x, 500, Map.of("error", "The shop server hit an unexpected error."));
        } finally { x.close(); }
    }

    static boolean originAllowed(HttpExchange x) {
        String origin = x.getRequestHeaders().getFirst("Origin");
        if (origin == null || origin.isBlank()) return true;
        String host = x.getRequestHeaders().getFirst("Host");
        return host != null && origin.equalsIgnoreCase((x instanceof HttpExchange ? (x.getRequestHeaders().getFirst("X-Forwarded-Proto") == null ? "http" : x.getRequestHeaders().getFirst("X-Forwarded-Proto")) : "http") + "://" + host);
    }

    static void get(HttpExchange x, String path) throws IOException {
        if (path.equals("/api/products")) { synchronized (LOCK) { json(x, 200, Map.of("products", readJson(PRODUCTS, List.of()))); } return; }
        if (path.equals("/api/site-images")) { synchronized (LOCK) { json(x, 200, Map.of("images", readSiteImages())); } return; }
        if (path.equals("/api/customer/session")) { getCustomerSession(x); return; }
        if (path.equals("/api/admin/session")) { json(x, 200, Map.of("authenticated", adminSession(x) != null)); return; }
        if (path.equals("/api/orders")) { if (!needAdmin(x)) return; synchronized (LOCK) { List<Object> orders=readJson(ORDERS,List.of()); List<Object> products=readJson(PRODUCTS,List.of()); for(Object ro:orders) for(Object ri:list(map(ro).get("items"))){Map<String,Object>item=map(ri);if(!item.containsKey("gender")){Map<String,Object>p=findById(products,str(item.get("productId")));if(p!=null)item.put("gender",p.get("gender"));}} json(x, 200, Map.of("orders", orders)); } return; }
        if (path.startsWith("/uploads/")) { serveUpload(x, Path.of(path).getFileName().toString()); return; }
        if (path.equals("/") || path.equals("/admin") || path.equals("/admin/") || path.equals("/account") || path.equals("/account/")) {
            String page = path.startsWith("/admin") ? "admin.html" : path.startsWith("/account") ? "account.html" : "index.html";
            serve(x, PUBLIC.resolve(page)); return;
        }
        if (path.equals("/track")) { x.getResponseHeaders().set("Location","/"); x.sendResponseHeaders(302,-1); return; }
        if (path.matches("/product/[a-zA-Z0-9_-]+")) { serve(x, PUBLIC.resolve("product.html")); return; }
        if (path.startsWith("/public/")) { serve(x, PUBLIC.resolve(Path.of(path).getFileName().toString())); return; }
        if (path.equals("/favicon.ico")) { x.sendResponseHeaders(204, -1); return; }
        json(x, 404, Map.of("error", "Not found."));
    }

    static void post(HttpExchange x, String path, Map<String,Object> b) throws IOException {
        if (path.equals("/api/login")) { adminLogin(x,b); return; }
        if (path.equals("/api/logout")) { clearCookie(x,"ss_admin"); SESSIONS.remove(cookie(x,"ss_admin")); json(x,200,Map.of("ok",true)); return; }
        if (path.equals("/api/customer/register")) { registerCustomer(x,b); return; }
        if (path.equals("/api/customer/login")) { loginCustomer(x,b); return; }
        if (path.equals("/api/customer/logout")) { logoutCustomer(x); return; }
        if (path.equals("/api/orders")) { createOrder(x,b); return; }
        if (path.equals("/api/product-images")) { if (!needAdmin(x)) return; String image=saveProductImage(x,str(b.get("imageData"))); if(image!=null)json(x,201,Map.of("image",image)); return; }
        if (path.equals("/api/products")) { if (!needAdmin(x)) return; createProduct(x,b); return; }
        if (path.equals("/api/site-images")) { if (!needAdmin(x)) return; updateSiteImage(x,b); return; }
        json(x,404,Map.of("error","This action is not available."));
    }

    static void patch(HttpExchange x, String path, Map<String,Object> b) throws IOException {
        if (path.matches("/api/orders/[A-Za-z0-9_-]+")) { if (!needAdmin(x)) return; patchOrder(x,path,b); return; }
        json(x,404,Map.of("error","Order not found."));
    }

    static void delete(HttpExchange x, String path) throws IOException {
        if (!needAdmin(x)) return;
        if (path.matches("/api/products/[A-Za-z0-9_-]+")) { String id=path.substring(path.lastIndexOf('/')+1); synchronized(LOCK){ List<Object> ps=readJson(PRODUCTS,List.of()); ps.removeIf(p->id.equals(map(p).get("id"))); writeJson(PRODUCTS,ps);} json(x,200,Map.of("ok",true)); return; }
        json(x,404,Map.of("error","Not found."));
    }

    static void adminLogin(HttpExchange x, Map<String,Object> b) throws IOException {
        String given=str(b.get("password"));
        if (!MessageDigest.isEqual(given.getBytes(StandardCharsets.UTF_8),ADMIN_PASSWORD.getBytes(StandardCharsets.UTF_8))) { json(x,401,Map.of("error","That password did not match.")); return; }
        String token=randomToken();SESSIONS.put(token,new Session(System.currentTimeMillis()+28800000L));
        jsonCookie(x,200,Map.of("ok",true),"ss_admin",token,28800);
    }

    static void registerCustomer(HttpExchange x, Map<String,Object> b) throws IOException {
        String email = clean(str(b.get("email")), 254).toLowerCase(Locale.ROOT);
        String phone = clean(str(b.get("phone")), 32);
        String phoneDigits = phone.replaceAll("\\D", "");
        String password = str(b.get("password"));
        String name = clean(str(b.get("name")), 100);
        String gender = clean(str(b.get("gender")), 24);
        String city = clean(str(b.get("city")), 80);
        Set<String> genders = Set.of("", "Woman", "Man", "Non-binary", "Prefer not to say");
        if (!email.matches("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$") || phoneDigits.length() < 10 || phoneDigits.length() > 15
                || password.length() < 12 || password.length() > 200 || name.length() < 2 || !genders.contains(gender)) {
            json(x, 400, Map.of("error", "Check your email, mobile number, password, name, and optional gender.")); return;
        }
        byte[] salt = new byte[16]; RANDOM.nextBytes(salt);
        String passwordHash;
        try { passwordHash = passwordHash(password, salt); }
        catch (Exception e) { throw new IOException("Could not secure the account password.", e); }
        String id = UUID.randomUUID().toString().replace("-", "").substring(0, 16);
        Map<String,Object> customer = new LinkedHashMap<>();
        customer.put("id", id); customer.put("name", name); customer.put("email", email); customer.put("phone", phone);
        customer.put("gender", gender); customer.put("city", city); customer.put("passwordSalt", Base64.getEncoder().encodeToString(salt));
        customer.put("passwordHash", passwordHash); customer.put("createdAt", now());
        synchronized (LOCK) {
            List<Object> customers = readJson(CUSTOMERS, List.of());
            for (Object raw : customers) {
                Map<String,Object> existing = map(raw);
                if (email.equalsIgnoreCase(str(existing.get("email"))) || phoneDigits.equals(phoneDigits(str(existing.get("phone"))))) {
                    json(x, 409, Map.of("error", "An account already uses that email or mobile number. Sign in instead.")); return;
                }
            }
            customers.add(customer); writeJson(CUSTOMERS, customers);
        }
        String token = randomToken();
        CUSTOMER_SESSIONS.put(token, new CustomerSession(id, System.currentTimeMillis() + 28800000L));
        jsonCookie(x, 201, Map.of("ok", true, "customer", publicCustomer(customer)), "ss_customer", token, 28800);
    }

    static void loginCustomer(HttpExchange x, Map<String,Object> b) throws IOException {
        String identifier = clean(str(b.get("identifier")), 254);
        String password = str(b.get("password"));
        String normalizedEmail = identifier.toLowerCase(Locale.ROOT);
        String normalizedPhone = phoneDigits(identifier);
        Map<String,Object> customer = null;
        synchronized (LOCK) {
            for (Object raw : readJson(CUSTOMERS, List.of())) {
                Map<String,Object> candidate = map(raw);
                if (normalizedEmail.equalsIgnoreCase(str(candidate.get("email"))) || (!normalizedPhone.isBlank() && normalizedPhone.equals(phoneDigits(str(candidate.get("phone")))))) {
                    customer = candidate; break;
                }
            }
        }
        boolean valid = false;
        try {
            byte[] salt = customer == null ? new byte[16] : Base64.getDecoder().decode(str(customer.get("passwordSalt")));
            byte[] expected = customer == null ? new byte[0] : Base64.getDecoder().decode(str(customer.get("passwordHash")));
            byte[] actual = passwordHashBytes(password, salt);
            valid = customer != null && expected.length > 0 && MessageDigest.isEqual(expected, actual);
        } catch (Exception ignored) { }
        if (!valid) { json(x, 401, Map.of("error", "Email/mobile number or password did not match.")); return; }
        String token = randomToken();
        CUSTOMER_SESSIONS.put(token, new CustomerSession(str(customer.get("id")), System.currentTimeMillis() + 28800000L));
        jsonCookie(x, 200, Map.of("ok", true, "customer", publicCustomer(customer)), "ss_customer", token, 28800);
    }

    static void logoutCustomer(HttpExchange x) throws IOException {
        CUSTOMER_SESSIONS.remove(cookie(x, "ss_customer"));
        clearCookie(x, "ss_customer");
        json(x, 200, Map.of("ok", true));
    }

    static void getCustomerSession(HttpExchange x) throws IOException {
        String token = cookie(x, "ss_customer");
        CustomerSession session = CUSTOMER_SESSIONS.get(token);
        if (session == null || session.expiresAt() < System.currentTimeMillis()) {
            CUSTOMER_SESSIONS.remove(token);
            json(x, 200, Map.of("authenticated", false)); return;
        }
        synchronized (LOCK) {
            Map<String,Object> customer = findById(readJson(CUSTOMERS, List.of()), session.customerId());
            if (customer == null) { CUSTOMER_SESSIONS.remove(token); json(x, 200, Map.of("authenticated", false)); return; }
            json(x, 200, Map.of("authenticated", true, "customer", publicCustomer(customer)));
        }
    }

    static Map<String,Object> publicCustomer(Map<String,Object> customer) {
        Map<String,Object> result = new LinkedHashMap<>();
        for (String field : List.of("id", "name", "email", "phone", "gender", "city")) result.put(field, str(customer.get(field)));
        return result;
    }

    static String phoneDigits(String phone) { return phone.replaceAll("\\D", ""); }

    static String passwordHash(String password, byte[] salt) throws Exception {
        return Base64.getEncoder().encodeToString(passwordHashBytes(password, salt));
    }

    static byte[] passwordHashBytes(String password, byte[] salt) throws Exception {
        PBEKeySpec spec = new PBEKeySpec(password.toCharArray(), salt, 210000, 256);
        try { return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded(); }
        finally { spec.clearPassword(); }
    }

    static void createOrder(HttpExchange x,Map<String,Object>b)throws IOException {
        List<Object> requested=list(b.get("items"));
        if(requested.isEmpty()||requested.size()>30){json(x,400,Map.of("error","Add at least one item to your bag."));return;}
        Map<String,Object> customerIn=map(b.get("customer"));
        String name=clean(str(customerIn.get("name")),100),phone=clean(str(customerIn.get("phone")),32),address=clean(str(customerIn.get("address")),300),city=clean(str(customerIn.get("city")),80),note=clean(str(customerIn.get("note")),500);
        int phoneDigits=phone.replaceAll("\\D","").length();
        if(name.length()<2||phoneDigits<10||phoneDigits>15||address.length()<8||city.length()<2){json(x,400,Map.of("error","Enter your name, valid mobile number, full delivery address, and city."));return;}
        if(!str(b.get("website")).isBlank()){json(x,400,Map.of("error","The order could not be accepted."));return;}
        List<Object> catalog=readJson(PRODUCTS,List.of()), items=new ArrayList<>();int subtotal=0;
        for(Object raw:requested){
            Map<String,Object> line=map(raw),product=findById(catalog,clean(str(line.get("productId")),32));
            String size=clean(str(line.get("size")),12);int quantity=Math.max(1,Math.min(10,integer(line.get("quantity"),1)));
            if(product==null||!list(product.get("sizes")).contains(size)){json(x,400,Map.of("error","One item or selected size is no longer available. Refresh the collection and try again."));return;}
            if(Boolean.TRUE.equals(product.get("demo"))){json(x,409,Map.of("error","Preview pieces cannot be ordered."));return;}
            int price=integer(product.get("price"),0);if(price<1){json(x,409,Map.of("error","This item is temporarily unavailable."));return;}
            Map<String,Object> item=new LinkedHashMap<>();item.put("productId",product.get("id"));item.put("name",product.get("name"));item.put("gender",product.get("gender"));item.put("category",product.get("category"));item.put("size",size);item.put("quantity",quantity);item.put("price",price);item.put("image",product.get("image"));items.add(item);subtotal+=price*quantity;
        }
        int shipping=subtotal>0&&subtotal<1999?99:0;String id="SS-"+UUID.randomUUID().toString().replace("-","").substring(0,8).toUpperCase(Locale.ROOT);
        Map<String,Object> customer=new LinkedHashMap<>();customer.put("name",name);customer.put("phone",phone);customer.put("address",address);customer.put("city",city);customer.put("note",note);
        Map<String,Object> order=new LinkedHashMap<>();order.put("id",id);order.put("createdAt",now());order.put("status","New");order.put("payment","Cash on Delivery");order.put("subtotal",subtotal);order.put("shipping",shipping);order.put("total",subtotal+shipping);order.put("customer",customer);order.put("items",items);
        synchronized(LOCK){List<Object> orders=readJson(ORDERS,List.of());orders.add(0,order);writeJson(ORDERS,orders);}
        json(x,201,Map.of("ok",true,"orderId",id,"total",subtotal+shipping,"payment","Cash on Delivery"));
    }

    static void createProduct(HttpExchange x,Map<String,Object>b)throws IOException {
        String name=clean(str(b.get("name")),100),gender=clean(str(b.get("gender")),12),category=clean(str(b.get("category")),48);int price=integer(b.get("price"),0),compare=integer(b.get("compareAt"),0);
        List<String> sizes=new ArrayList<>();for(Object z:list(b.get("sizes"))){String s=clean(str(z),10);if(!s.isBlank()&&!sizes.contains(s))sizes.add(s);}
        if(name.isBlank()||!(gender.equals("Men")||gender.equals("Women"))||category.isBlank()||price<1||price>1000000||sizes.isEmpty()){json(x,400,Map.of("error","Add a name, category, gender, price up to ₹10,00,000, and at least one size."));return;}
        List<String> images=new ArrayList<>();List<Object> requestedImages=list(b.get("images"));
        if(requestedImages.size()>10){json(x,400,Map.of("error","Add no more than 10 photos for one piece."));return;}
        for(Object raw:requestedImages){String url=clean(str(raw),2000);if(!(url.startsWith("https://")||url.startsWith("/uploads/"))){json(x,400,Map.of("error","One of the product photos is not available."));return;}if(!images.contains(url))images.add(url);}
        if(images.isEmpty()){
            String image=clean(str(b.get("imageUrl")),2000),data=str(b.get("imageData"));
            if(!data.isBlank()){image=saveProductImage(x,data);if(image==null)return;}
            if(image.startsWith("https://")||image.startsWith("/uploads/"))images.add(image);
        }
        if(images.isEmpty()){json(x,400,Map.of("error","Choose at least one product photo before saving."));return;}
        String image=images.get(0);
        Map<String,Object> p=new LinkedHashMap<>();p.put("id",UUID.randomUUID().toString().replace("-","").substring(0,12));p.put("name",name);p.put("gender",gender);p.put("category",category);p.put("price",price);p.put("compareAt",Math.max(0,compare));p.put("sizes",sizes);p.put("image",image);p.put("images",images);p.put("badge",clean(str(b.get("badge")),20));p.put("description",clean(str(b.get("description")),500));p.put("createdAt",now());
        synchronized(LOCK){List<Object> ps=readJson(PRODUCTS,List.of());ps.add(0,p);writeJson(PRODUCTS,ps);}json(x,201,Map.of("product",p));
    }

    static String saveProductImage(HttpExchange x,String data)throws IOException {
        int comma=data.indexOf(',');String header=comma<0?"":data.substring(0,comma),mime=header.startsWith("data:")&&header.endsWith(";base64")?header.substring(5,header.length()-7):"";
        if(!Set.of("image/jpeg","image/png","image/webp").contains(mime)||comma<0){json(x,400,Map.of("error","Choose a JPG, PNG, or WEBP product photo."));return null;}
        byte[] bytes;try{bytes=Base64.getDecoder().decode(data.substring(comma+1));}catch(Exception e){json(x,400,Map.of("error","That image could not be read."));return null;}
        if(bytes.length==0||bytes.length>MAX_UPLOAD){json(x,400,Map.of("error","Each product photo must be smaller than 8 MB."));return null;}
        String ext=mime.equals("image/jpeg")?"jpg":mime.substring(6),filename=UUID.randomUUID().toString().replace("-","")+"."+ext;
        Files.write(UPLOADS.resolve(filename),bytes,StandardOpenOption.CREATE_NEW);
        return "/uploads/"+filename;
    }

    static Map<String,Object> readSiteImages() {
        Map<String,Object> images = new LinkedHashMap<>(DEFAULT_SITE_IMAGES);
        try {
            Map<String,Object> saved = map(Json.parse(Files.readString(SITE_IMAGES, StandardCharsets.UTF_8)));
            for (String slot : DEFAULT_SITE_IMAGES.keySet()) {
                Object value = saved.get(slot);
                if (value instanceof String image && (image.startsWith("https://") || image.startsWith("/uploads/"))) images.put(slot, image);
            }
        } catch (Exception ignored) {}
        return images;
    }

    static void updateSiteImage(HttpExchange x, Map<String,Object> b) throws IOException {
        String slot = str(b.get("slot"));
        if (!DEFAULT_SITE_IMAGES.containsKey(slot)) { json(x,400,Map.of("error","Choose one of the four storefront photo slots.")); return; }
        String data = str(b.get("imageData"));
        int comma = data.indexOf(',');
        String header = comma < 0 ? "" : data.substring(0, comma);
        String mime = header.startsWith("data:") && header.endsWith(";base64") ? header.substring(5, header.length()-7) : "";
        if (!Set.of("image/jpeg","image/png","image/webp").contains(mime) || comma < 0) { json(x,400,Map.of("error","Choose a JPG, PNG, or WEBP photo.")); return; }
        byte[] bytes;
        try { bytes = Base64.getDecoder().decode(data.substring(comma+1)); } catch (Exception e) { json(x,400,Map.of("error","That image could not be read.")); return; }
        if (bytes.length == 0 || bytes.length > MAX_UPLOAD) { json(x,400,Map.of("error","Storefront photos must be smaller than 8 MB.")); return; }
        String ext = mime.equals("image/jpeg") ? "jpg" : mime.substring(6);
        String filename = "site-" + slot + "-" + UUID.randomUUID().toString().replace("-", "") + "." + ext;
        Files.write(UPLOADS.resolve(filename), bytes, StandardOpenOption.CREATE_NEW);
        String image = "/uploads/" + filename;
        Map<String,Object> images;
        synchronized (LOCK) {
            images = readSiteImages();
            images.put(slot, image);
            writeJson(SITE_IMAGES, images);
        }
        json(x,200,Map.of("ok",true,"images",images));
    }

    static void patchOrder(HttpExchange x,String path,Map<String,Object>b)throws IOException {
        String id=path.substring(path.lastIndexOf('/')+1),status=str(b.get("status"));
        if(!Set.copyOf(ORDER_STATUSES).contains(status)){json(x,400,Map.of("error","Choose a valid order status."));return;}
        synchronized(LOCK){List<Object> orders=readJson(ORDERS,List.of());Map<String,Object>o=findById(orders,id);if(o==null){json(x,404,Map.of("error","Order not found."));return;}o.put("status",status);if(status.equals("Delivered"))o.put("deliveredAt",now());writeJson(ORDERS,orders);}json(x,200,Map.of("ok",true));
    }
    static void serveUpload(HttpExchange x,String file)throws IOException {
        Path p=UPLOADS.resolve(file).normalize();if(!p.startsWith(UPLOADS)){json(x,404,Map.of("error","Not found."));return;}
        if(file.startsWith("packing-")){
            if(adminSession(x)==null){json(x,404,Map.of("error","This file is not available."));return;}
        }
        serve(x,p,true);
    }
    static void serve(HttpExchange x,Path p)throws IOException{serve(x,p,false);}
    static void serve(HttpExchange x,Path p,boolean cache)throws IOException {try{Path f=p.toRealPath();if(!f.startsWith(PUBLIC.toRealPath())&&!f.startsWith(UPLOADS.toRealPath())){json(x,404,Map.of("error","Not found."));return;}byte[] bytes=Files.readAllBytes(f);String type=Files.probeContentType(f);if(type==null)type=mime(f);x.getResponseHeaders().set("Content-Type",type+(type.startsWith("text/")||type.contains("javascript")?"; charset=utf-8":""));x.getResponseHeaders().set("Cache-Control",cache?"public, max-age=86400":"no-cache");x.sendResponseHeaders(200,bytes.length);x.getResponseBody().write(bytes);}catch(NoSuchFileException e){json(x,404,Map.of("error","Not found."));}}
    static String mime(Path f){String n=f.getFileName().toString().toLowerCase(Locale.ROOT);if(n.endsWith(".css"))return"text/css";if(n.endsWith(".js"))return"text/javascript";if(n.endsWith(".html"))return"text/html";if(n.endsWith(".svg"))return"image/svg+xml";if(n.endsWith(".json"))return"application/json";if(n.endsWith(".mp4"))return"video/mp4";if(n.endsWith(".webm"))return"video/webm";if(n.endsWith(".mov"))return"video/quicktime";return"application/octet-stream";}
    static Map<String,Object> readBody(HttpExchange x)throws IOException {long length=0;try{length=Long.parseLong(x.getRequestHeaders().getFirst("Content-Length"));}catch(Exception ignored){}if(length>MAX_BODY)throw new IllegalArgumentException("Request is too large.");byte[] bytes=x.getRequestBody().readNBytes(MAX_BODY+1);if(bytes.length>MAX_BODY)throw new IllegalArgumentException("Request is too large.");try{return map(Json.parse(new String(bytes,StandardCharsets.UTF_8)));}catch(Exception e){throw new IllegalArgumentException("Please send valid form data.");}}
    static void json(HttpExchange x,int status,Object value)throws IOException {byte[] bytes=Json.stringify(value).getBytes(StandardCharsets.UTF_8);x.getResponseHeaders().set("Content-Type","application/json; charset=utf-8");x.getResponseHeaders().set("Cache-Control","no-store");x.sendResponseHeaders(status,bytes.length);x.getResponseBody().write(bytes);}
    static void jsonCookie(HttpExchange x,int status,Object value,String name,String token,int age)throws IOException {String secure="https".equalsIgnoreCase(x.getRequestHeaders().getFirst("X-Forwarded-Proto"))?"; Secure":"";x.getResponseHeaders().add("Set-Cookie",name+"="+token+"; HttpOnly; SameSite=Lax; Path=/; Max-Age="+age+secure);json(x,status,value);}
    static void clearCookie(HttpExchange x,String name){String secure="https".equalsIgnoreCase(x.getRequestHeaders().getFirst("X-Forwarded-Proto"))?"; Secure":"";x.getResponseHeaders().add("Set-Cookie",name+"=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0"+secure);}
    static String cookie(HttpExchange x,String name){String all=x.getRequestHeaders().getFirst("Cookie");if(all==null)return"";for(String p:all.split(";")){String[]kv=p.trim().split("=",2);if(kv.length==2&&kv[0].equals(name))return kv[1];}return"";}
    static Session session(HttpExchange x,String name){String token=cookie(x,name);Session s=SESSIONS.get(token);if(s==null||s.expiresAt()<System.currentTimeMillis()){SESSIONS.remove(token);return null;}return s;}
    static Session adminSession(HttpExchange x){return session(x,"ss_admin");}
    static boolean needAdmin(HttpExchange x)throws IOException{if(adminSession(x)!=null)return true;unauthorized(x);return false;}static void unauthorized(HttpExchange x)throws IOException{json(x,401,Map.of("error","Please sign in to continue."));}
    static String randomToken(){byte[] bytes=new byte[32];RANDOM.nextBytes(bytes);return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);}
    static boolean isLocalPreview(){return HOST.equals("127.0.0.1")||HOST.equalsIgnoreCase("localhost")||HOST.equals("::1");}
    static String now(){return Instant.now().toString();}static int integer(Object n,int def){try{return (int)Math.round(Double.parseDouble(String.valueOf(n)));}catch(Exception e){return def;}}static String str(Object x){return x==null?"":String.valueOf(x);}static String clean(String s,int max){return s.replaceAll("[\\x00-\\x1F\\x7F]","").trim().substring(0,Math.min(s.replaceAll("[\\x00-\\x1F\\x7F]","").trim().length(),max));}
    @SuppressWarnings("unchecked")static Map<String,Object> map(Object o){return o instanceof Map<?,?>?(Map<String,Object>)o:new LinkedHashMap<>();}@SuppressWarnings("unchecked")static List<Object> list(Object o){return o instanceof List<?>?(List<Object>)o:new ArrayList<>();}
    static Map<String,Object> findById(List<Object> list,String id){for(Object item:list){Map<String,Object>m=map(item);if(id.equals(m.get("id")))return m;}return null;}
    static void writeJson(Path file,Object data){try{Path tmp=file.resolveSibling(file.getFileName()+".tmp");Files.writeString(tmp,Json.stringify(data),StandardCharsets.UTF_8);Files.move(tmp,file,StandardCopyOption.REPLACE_EXISTING,StandardCopyOption.ATOMIC_MOVE);}catch(IOException e){throw new UncheckedIOException(e);}}
    static List<Object> readJson(Path file,List<Object> fallback){try{return list(Json.parse(Files.readString(file,StandardCharsets.UTF_8)));}catch(Exception e){return new ArrayList<>(fallback);}}
    static String decode(String s){try{return URLDecoder.decode(s,StandardCharsets.UTF_8);}catch(Exception e){return s;}}
    /** Small strict JSON codec, avoiding external build/download dependencies. */
    static final class Json {
        final String s;int i;Json(String s){this.s=s;}static Object parse(String s){Json p=new Json(s);Object v=p.value();p.ws();if(p.i!=s.length())throw new IllegalArgumentException();return v;}
        void ws(){while(i<s.length()&&Character.isWhitespace(s.charAt(i)))i++;}Object value(){ws();if(i>=s.length())throw new IllegalArgumentException();char c=s.charAt(i);if(c=='{')return object();if(c=='[')return array();if(c=='"')return string();if(c=='t'&&word("true"))return true;if(c=='f'&&word("false"))return false;if(c=='n'&&word("null"))return null;return number();}
        boolean word(String w){if(s.startsWith(w,i)){i+=w.length();return true;}return false;}Map<String,Object>object(){i++;Map<String,Object>m=new LinkedHashMap<>();ws();if(take('}'))return m;while(true){ws();String k=string();ws();if(!take(':'))throw new IllegalArgumentException();m.put(k,value());ws();if(take('}'))return m;if(!take(','))throw new IllegalArgumentException();}}
        List<Object>array(){i++;List<Object>a=new ArrayList<>();ws();if(take(']'))return a;while(true){a.add(value());ws();if(take(']'))return a;if(!take(','))throw new IllegalArgumentException();}}
        String string(){if(!take('"'))throw new IllegalArgumentException();StringBuilder b=new StringBuilder();while(i<s.length()){char c=s.charAt(i++);if(c=='"')return b.toString();if(c=='\\'){if(i>=s.length())throw new IllegalArgumentException();char e=s.charAt(i++);switch(e){case '"','\\','/'->b.append(e);case 'b'->b.append('\b');case 'f'->b.append('\f');case 'n'->b.append('\n');case 'r'->b.append('\r');case 't'->b.append('\t');case 'u'->{if(i+4>s.length())throw new IllegalArgumentException();b.append((char)Integer.parseInt(s.substring(i,i+4),16));i+=4;}default->throw new IllegalArgumentException();}}else b.append(c);}throw new IllegalArgumentException();}
        boolean take(char c){if(i<s.length()&&s.charAt(i)==c){i++;return true;}return false;}Number number(){int st=i;if(take('-')){}while(i<s.length()&&Character.isDigit(s.charAt(i)))i++;if(take('.'))while(i<s.length()&&Character.isDigit(s.charAt(i)))i++;if(i<s.length()&&(s.charAt(i)=='e'||s.charAt(i)=='E')){i++;if(i<s.length()&&(s.charAt(i)=='+'||s.charAt(i)=='-'))i++;while(i<s.length()&&Character.isDigit(s.charAt(i)))i++;}String n=s.substring(st,i);if(n.isBlank())throw new IllegalArgumentException();try{return n.contains(".")||n.contains("e")||n.contains("E")?Double.valueOf(n):Long.valueOf(n);}catch(Exception e){throw new IllegalArgumentException();}}
        static String stringify(Object o){StringBuilder b=new StringBuilder();write(b,o);return b.toString();}static void write(StringBuilder b,Object o){if(o==null){b.append("null");return;}if(o instanceof String s){b.append('"');for(char c:s.toCharArray())switch(c){case '"'->b.append("\\\"");case '\\'->b.append("\\\\");case '\n'->b.append("\\n");case '\r'->b.append("\\r");case '\t'->b.append("\\t");default->{if(c<32)b.append(String.format("\\u%04x",(int)c));else b.append(c);}}b.append('"');return;}if(o instanceof Number||o instanceof Boolean){b.append(o);return;}if(o instanceof Map<?,?>m){b.append('{');boolean first=true;for(var e:m.entrySet()){if(!first)b.append(',');first=false;write(b,String.valueOf(e.getKey()));b.append(':');write(b,e.getValue());}b.append('}');return;}if(o instanceof Iterable<?>it){b.append('[');boolean first=true;for(Object v:it){if(!first)b.append(',');first=false;write(b,v);}b.append(']');return;}write(b,String.valueOf(o));}
    }
}
