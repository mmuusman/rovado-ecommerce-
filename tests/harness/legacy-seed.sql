-- Rows shaped like the hosted data before modernisation. All people are invented.
insert into auth.users (id, email, encrypted_password, raw_user_meta_data) values
  ('00000000-0000-4000-8000-0000000000a1','admin@rovado.test', extensions.crypt('Test-Admin-Passw0rd', extensions.gen_salt('bf',4)), '{"full_name":"Ada Admin"}'),
  ('00000000-0000-4000-8000-0000000000c1','casey@rovado.test', extensions.crypt('Test-Casey-Passw0rd', extensions.gen_salt('bf',4)), '{"full_name":"Casey Customer"}'),
  ('00000000-0000-4000-8000-0000000000c2','robin@rovado.test', extensions.crypt('Test-Robin-Passw0rd', extensions.gen_salt('bf',4)), '{"full_name":"Robin Rival"}');
update public.profiles set role = 'admin' where email = 'admin@rovado.test';
insert into public.categories (name, slug) values ('Cellphones','cellphones'), ('Laptops','laptops');
insert into public.products (title, slug, brand, sku, category, price, old_price, stock, stock_quantity, rating, reviews, badge, is_new, is_featured, is_popular, is_best_seller,
  short_description, description, processor, ram, storage, display, operating_system, camera, gpu, shipping, image) values
  ('Test Phone Pro 256GB','test-phone-pro-256gb','Apple','T-PH-1','cellphones-tablets',999.99,1199.99,'in',10,5,142,'Best Seller',true,true,true,true,'Large phone.','A large test phone.','A18 Pro','8GB','256GB','6.9" OLED','iOS 18','48MP',null,'Free shipping','/placeholder-product.svg'),
  ('Test Phone Mini 128GB','test-phone-mini-128gb','Samsung','T-PH-2','cellphones-tablets',499.50,599.00,'in',5,4,98,'Hot',true,true,false,false,'Small phone.','A small test phone.','Snapdragon 8','12GB','128GB','6.2" OLED','Android 15','50MP',null,'Free shipping','/placeholder-product.svg'),
  ('Test Laptop 16','test-laptop-16','Dell','T-LT-1','laptops-computers',2199.00,2499.00,'in',3,4,47,'New',false,true,true,false,'Creator laptop.','A test laptop.','Core Ultra 9','32GB','1TB','16.3" OLED','Windows 11',null,'RTX 4070','Free shipping','/placeholder-product.svg'),
  ('Test Laptop Air','test-laptop-air','Apple','T-LT-2','laptops-computers',120.00,150.00,'in',1,5,12,'Sale',false,false,false,false,'Last one.','A light laptop.','M3','16GB','512GB','15.3" LCD','macOS',null,null,'Free shipping','/placeholder-product.svg'),
  ('Test Phone Sold Out','test-phone-sold-out','Google','T-PH-3','cellphones-tablets',799.00,899.00,'out',0,4,52,'Sale',false,false,false,false,'Sold out phone.','No stock.','Tensor G4','12GB','128GB','6.3" OLED','Android 15','50MP',null,'Free shipping','/placeholder-product.svg');
insert into public.orders (user_id, subtotal, shipping, tax, total, status, payment_method, payment_status, delivery_status, billing) values
  ('00000000-0000-4000-8000-0000000000c1',999.99,10.00,20.00,1029.99,'processing','stripe','paid','processing','{"first_name":"Casey","last_name":"Customer","email":"casey@rovado.test","phone":"+15550100","street":"1 Test St","city":"Testville","zip":"10001","country":"United States","transaction":{"mock_mode":true,"status":"succeeded"}}'),
  ('00000000-0000-4000-8000-0000000000c2',499.50,5.00,9.99,514.49,'pending','cod','pending','processing','{"first_name":"Robin","last_name":"Rival","email":"robin@rovado.test","street":"2 Test St","city":"Testville","zip":"10002","country":"United States"}');
insert into public.order_items (order_id, product_id, title, price, qty) values (1,1,'Test Phone Pro 256GB',999.99,1),(2,2,'Test Phone Mini 128GB',499.50,1);
insert into public.reviews (product_id, user_id, user_name, user_email, rating, title, comment) values
  (1,'00000000-0000-4000-8000-0000000000c1','Casey Customer','casey@rovado.test',4,'Solid','Works well in testing.');
insert into storage.objects (bucket_id, name) values ('avatars','00000000-0000-4000-8000-0000000000c1/avatar-1.jpg');
