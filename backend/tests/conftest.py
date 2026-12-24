"""
Keep tests off the real database.

api.main calls load_dotenv(), and local .env files point at the shared
Supabase project. load_dotenv() does not override variables that are already
set, so blanking them here (before the app is imported) makes every
papers_db._client() call return None and the services use their in-memory
fallbacks. Tests that need a database double patch papers_db._client.
"""
import os

os.environ["SUPABASE_URL"] = ""
os.environ["SUPABASE_SERVICE_KEY"] = ""
