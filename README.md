# S&S Signature

Responsive men's and women's clothing storefront with a Java 17 backend and a private admin studio.

## Run the shop on this Mac

1. Open this project folder in Finder and double-click `start.command`, or open Terminal in this folder and run `java --add-modules jdk.httpserver server/StoreServer.java`.
2. Storefront: http://127.0.0.1:8000
3. Private admin studio: http://127.0.0.1:8000/admin
4. The local preview admin password is `signature123`.

In the admin studio, sign in to add products with up to 10 JPG/PNG/WEBP photos (8 MB each). The storefront swaps to another product photo on desktop hover, has a tap-to-change photo control on phones, and shows selectable thumbnails on the full product page. You can also manage the four home page photos: the hero, women’s collection, men’s collection, and story image. The shop starts with an empty catalog so no sample clothes appear as if they were real products.

Wholesale links open a contact panel with separate prefilled WhatsApp messages for wholesale enquiries and customer support.

Customers can browse without an account, add sizes to a local shopping bag, then place a Cash on Delivery order with their name, required mobile number, address and city. Delivery is ₹99 below ₹1,999 and free at or above ₹1,999. Orders are stored in `data/orders.json`; the private admin studio shows the full order, lets you call or WhatsApp the customer, and update its status. A confirmation with the order ID appears to the customer after submission.

## Before putting it on the public internet

This project is prepared to run as a single Java server, but it has not been deployed to a public host. A domain and hosting account were not provided. On the host, use Java 17+, set `HOST=0.0.0.0`, set a unique private `ADMIN_PASSWORD` of at least 14 characters, and configure persistent storage paths using `DATA_DIR` and `UPLOADS_DIR`. Keep those directories on a persistent disk and back them up; orders, product photos, homepage photos, and the catalog are saved there. Put the server behind HTTPS. The local default password is rejected when bound for non-local use.

Start a single app instance: admin sessions live in server memory. Customers currently receive an on-screen order confirmation and can open WhatsApp to contact the store; there is no automatic SMS, OTP, online payment, customer account, email newsletter, or customer-facing order-tracking system in this launch version. COD payment is collected by the store at delivery.

Old customer records and existing order records are preserved in their data files, but customer sign-in and OTP pages/APIs are no longer available. Existing uploads are kept. No product samples are included in the public catalog.
