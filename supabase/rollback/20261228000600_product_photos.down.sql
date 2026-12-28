-- Stops new uploads. Photos already uploaded stay, because products and past orders show them.
drop policy if exists product_photos_staff on storage.objects;
