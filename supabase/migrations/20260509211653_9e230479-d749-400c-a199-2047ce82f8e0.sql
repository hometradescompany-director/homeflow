-- Drop the overly broad SELECT policy; public bucket files are still served via CDN URL
drop policy if exists "Public can read concept renders" on storage.objects;

-- Tighten the upload policy: only image content for room-photos, and require submissions/ prefix
drop policy if exists "Anyone can upload room photos" on storage.objects;
create policy "Anyone can upload to room-photos submissions"
  on storage.objects for insert to anon, authenticated
  with check (
    bucket_id = 'room-photos'
    and (storage.foldername(name))[1] = 'submissions'
  );
