# S&S Signature

Responsive men's and women's clothing storefront with a Java 17 backend and a private admin studio.

## Run the shop on this Mac

1. Open this project folder in VS Code and run **Terminal → Run Task → Run S&S Signature**, double-click `start.command` in Finder, or run `PORT=8001 java --add-modules jdk.httpserver server/StoreServer.java` in Terminal from this folder.
2. Storefront: http://127.0.0.1:8001
3. Private admin studio: http://127.0.0.1:8001/admin
4. The local preview admin password is `signature123`.

In the admin studio, sign in to add products with up to 10 JPG/PNG/WEBP photos (8 MB each). The storefront swaps to another product photo on desktop hover, has a tap-to-change photo control on phones, and shows selectable thumbnails on the full product page. You can also manage the four home page photos: the hero, women’s collection, men’s collection, and story image. The catalog includes six clearly marked preview pieces for layout review; they cannot be purchased. Replace them with verified product details before selling.

Wholesale links open a contact panel with separate prefilled WhatsApp messages for wholesale enquiries and customer support.

Customers can browse without an account, add sizes to a local shopping bag, then place a Cash on Delivery order with their name, required mobile number, address and city. Delivery is ₹99 below ₹1,999 and free at or above ₹1,999. Orders are stored in `data/orders.json`; the private admin studio shows the full order, lets you call or WhatsApp the customer, and update its status. A confirmation with the order ID appears to the customer after submission.

Customers can also open `/account` to sign in with their email or mobile number and password, or create an account with both contact details. Profile setup asks for a name; gender and city are optional. Passwords are stored as salted PBKDF2 hashes. Signed-in customer details prefill name, mobile number and city at checkout, while guest checkout remains available. The app does not have an email/SMS verification provider or password-reset flow yet, so connect those before using customer accounts on a public store.

## Before putting it on the public internet

This project is prepared to run as a single Java server, but it has not been deployed to a public host. A domain and hosting account were not provided. On the host, use Java 17+, set `HOST=0.0.0.0`, set a unique private `ADMIN_PASSWORD` of at least 14 characters, and configure persistent storage paths using `DATA_DIR` and `UPLOADS_DIR`. Keep those directories on a persistent disk and back them up; orders, product photos, homepage photos, and the catalog are saved there. Put the server behind HTTPS. The local default password is rejected when bound for non-local use.

Start a single app instance: admin and customer sessions live in server memory. Customers receive an on-screen order confirmation and can open WhatsApp to contact the store; there is no automatic SMS, OTP, online payment, email newsletter, or customer-facing order-tracking system in this launch version. COD payment is collected by the store at delivery.

Customer accounts are stored in `data/customers.json`; old customer records and existing order records are preserved in their data files. Existing uploads are kept. The six preview entries are marked as samples and rejected at checkout; replace them with verified inventory before accepting orders.
