-- The poi_details loader (20261203000070) stays shut between uploads: nobody can call it until
-- scripts/enrich/upload_details.py's `secret` step arms it (grant to anon + the secret's hash),
-- and its disarm step shuts it again (delete the hash + revoke). Security advisor, Dec 8, 2026:
-- a SECURITY DEFINER function anon can execute, even one that refuses without the secret.
revoke execute on function public.load_poi_details(text, jsonb) from public, anon, authenticated;
