diff --git a/D:\VisualStudioPython\extenstion\backend\WEBSITE_INTEGRATION.md b/D:\VisualStudioPython\extenstion\backend\WEBSITE_INTEGRATION.md
new file mode 100644
--- /dev/null
+++ b/D:\VisualStudioPython\extenstion\backend\WEBSITE_INTEGRATION.md
@@ -0,0 +1,410 @@
+# Website Integration Guide
+
+This document is for the separate website team. The website must share the
+existing Supabase project and PostgreSQL database, while keeping its own
+frontend session storage and its own backend API.
+
+## 1. Architecture To Keep
+
+```text
+Website browser
+  -> Supabase Auth (email/password or Google OAuth)
+  -> receives a Supabase access-token JWT
+  -> Website backend: Authorization: Bearer <access-token>
+  -> Website backend verifies JWT and derives user ID
+  -> PostgreSQL queries filtered by that user ID
+```
+
+Use the same Supabase project as the extension. A user who signs in with the
+same Supabase Auth user has the same immutable UUID in both applications:
+
+```text
+auth.users.id == JWT sub == public.users.id == application row user_id
+```
+
+The extension and website do not share browser session storage. A user may need
+to sign in separately in each client, but both clients resolve to the same
+Supabase user and therefore the same application data.
+
+Do not connect the website browser directly to PostgreSQL. Do not expose a
+database password, Supabase service-role key, Supabase JWT secret, Redis URL,
+or Gemini keys to the browser.
+
+## 2. Supabase Configuration Shared By Both Clients
+
+Both clients require the same values:
+
+```dotenv
+SUPABASE_URL=https://<project-ref>.supabase.co
+SUPABASE_PUBLISHABLE_KEY=<publishable-key>
+```
+
+The publishable key is intended for browser clients. It identifies the
+Supabase project; it is not a database administrator credential.
+
+Configure the following once in the Supabase Dashboard for the shared project:
+
+1. Enable Email/password and Google under Authentication > Providers.
+2. Add the website callback URL exactly, for example:
+   `https://app.example.com/auth/callback`
+3. Keep the existing Chrome callback URL for the extension:
+   `https://<extension-id>.chromiumapp.org/supabase-auth`
+4. Set the production Site URL to the website URL.
+5. Enable Confirm Email if email ownership must be verified.
+6. Disable manual identity linking unless it is an explicit product feature.
+7. Configure session expiry, inactivity timeout, and maximum lifetime according
+   to the product's security requirements.
+
+Use exact production redirect URLs. Do not use broad wildcard redirect URLs in
+production.
+
+Important: Supabase can automatically link verified identities with the same
+email address. The current product requirement must explicitly decide whether
+email/password and Google users with the same verified email should be the same
+account. The website cannot override this behavior in frontend code.
+
+## 3. Website Frontend Authentication
+
+The simplest implementation mirrors the extension: the website frontend uses
+`@supabase/supabase-js`, owns its own persisted session, and sends the access
+token to the website backend.
+
+### Browser Environment Variables
+
+Use only public values in browser-exposed variables. The prefix depends on the
+framework.
+
+```dotenv
+# Vite example
+VITE_SUPABASE_URL=https://<project-ref>.supabase.co
+VITE_SUPABASE_PUBLISHABLE_KEY=<publishable-key>
+VITE_WEBSITE_API_BASE_URL=https://api.example.com
+```
+
+Never prefix these with `VITE_`, `NEXT_PUBLIC_`, or another browser-exposed
+prefix:
+
+```dotenv
+DATABASE_URL=
+SUPABASE_JWT_SECRET=
+SUPABASE_SERVICE_ROLE_KEY=
+REDIS_URL=
+GEMINI_API_KEY=
+```
+
+### Supabase Browser Client
+
+```ts
+import { createClient } from "@supabase/supabase-js";
+
+export const supabase = createClient(
+  import.meta.env.VITE_SUPABASE_URL,
+  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
+  {
+    auth: {
+      flowType: "pkce",
+      autoRefreshToken: true,
+      persistSession: true,
+      detectSessionInUrl: false,
+    },
+  },
+);
+```
+
+`persistSession` stores the website session in the website's own browser
+storage. `autoRefreshToken` refreshes access tokens before expiry while the
+page is active. `detectSessionInUrl: false` means the callback page explicitly
+exchanges the PKCE code instead of allowing implicit URL parsing.
+
+### Email/Password Examples
+
+```ts
+await supabase.auth.signUp({
+  email,
+  password,
+  options: {
+    emailRedirectTo: "https://app.example.com/auth/callback",
+  },
+});
+
+await supabase.auth.signInWithPassword({ email, password });
+```
+
+With Confirm Email enabled, sign-up creates the user but does not necessarily
+return a usable session until the user clicks the verification link.
+
+### Google OAuth Example
+
+```ts
+const redirectTo = "https://app.example.com/auth/callback";
+
+const { data, error } = await supabase.auth.signInWithOAuth({
+  provider: "google",
+  options: {
+    redirectTo,
+    queryParams: {
+      prompt: "select_account",
+    },
+  },
+});
+
+if (error) throw error;
+```
+
+`prompt: "select_account"` asks Google to display an account chooser. Google
+ultimately controls its own session UX, so it is a request rather than an
+absolute guarantee.
+
+Unlike the Chrome extension, a website must not use `chrome.identity`. Normal
+browser navigation is correct for a website.
+
+### PKCE Callback Page
+
+On `https://app.example.com/auth/callback`, exchange the code exactly once:
+
+```ts
+const code = new URL(window.location.href).searchParams.get("code");
+if (!code) throw new Error("Missing authorization code");
+
+const { data, error } = await supabase.auth.exchangeCodeForSession(code);
+if (error || !data.session) throw error ?? new Error("Session exchange failed");
+
+window.history.replaceState({}, document.title, "/");
+```
+
+PKCE creates a local verifier before sign-in. Supabase accepts the returned
+authorization code only when it is exchanged with that verifier. Do not copy
+the code to another device, do not log it, and do not retry an already-used
+code.
+
+### Calling The Website Backend
+
+```ts
+async function websiteFetch(path: string, init: RequestInit = {}) {
+  const { data, error } = await supabase.auth.getSession();
+  if (error) throw error;
+  if (!data.session?.access_token) throw new Error("Please sign in again");
+
+  return fetch(`${import.meta.env.VITE_WEBSITE_API_BASE_URL}${path}`, {
+    ...init,
+    headers: {
+      ...init.headers,
+      "Content-Type": "application/json",
+      Authorization: `Bearer ${data.session.access_token}`,
+    },
+  });
+}
+```
+
+`getSession()` is a fast local session read and refreshes when necessary. It is
+appropriate for obtaining the token to send to the website backend. Do not use
+the session object as the backend's authorization decision.
+
+## 4. Website Backend Authentication
+
+The website backend must validate the bearer token independently. It must never
+trust a user ID supplied in a request body, URL, query parameter, or browser
+state.
+
+### Required Backend Environment Variables
+
+```dotenv
+ENVIRONMENT=production
+DEBUG=false
+DATABASE_URL=postgresql://<database-user>:<password>@<host>:<port>/postgres?sslmode=require
+SUPABASE_URL=https://<project-ref>.supabase.co
+SUPABASE_JWT_AUDIENCE=authenticated
+DEFAULT_CORS_ORIGINS=https://app.example.com
+SENTRY_DSN=<optional>
+```
+
+For the recommended asymmetric Supabase signing key configuration, the backend
+does not need `SUPABASE_JWT_SECRET`. It obtains public verification keys from:
+
+```text
+https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json
+```
+
+Use an asymmetric signing key such as ES256 or RS256. Do not add a Supabase JWT
+secret to the website backend merely to make local HS256 verification work.
+
+### Verification Rules
+
+For every protected endpoint:
+
+1. Require `Authorization: Bearer <JWT>`.
+2. Reject a missing or malformed bearer token with `401`.
+3. Read the untrusted JWT header only to obtain `alg` and `kid`.
+4. Obtain the corresponding public key from the Supabase JWKS endpoint.
+5. Verify signature, allowed asymmetric algorithm, issuer, audience, expiry,
+   and UUID subject.
+6. Set `current_user_id` from the verified `sub` claim.
+7. Load `public.users` with that UUID. Return `403` if provisioning is not
+   complete.
+8. Use `current_user_id` for every database read, write, update, and delete.
+
+Equivalent FastAPI-style pseudocode:
+
+```py
+def get_current_user_id(authorization: str) -> UUID:
+    token = parse_bearer(authorization)
+    header = jwt.get_unverified_header(token)
+    algorithm = header["alg"]
+    if algorithm not in {"ES256", "RS256"}:
+        raise HTTPException(401, "Invalid token")
+
+    signing_key = jwks_client.get_signing_key_from_jwt(token)
+    payload = jwt.decode(
+        token,
+        signing_key.key,
+        algorithms=[algorithm],
+        issuer="https://<project-ref>.supabase.co/auth/v1",
+        audience="authenticated",
+    )
+    return UUID(payload["sub"])
+```
+
+The extension's current verifier is the reference location:
+`backend/app/services/supabase_auth.py`. Its legacy HS256 compatibility branch
+is not a model for the website backend. The shared `Settings` class currently
+does not define `supabase_jwt_secret`, so that branch is not deployable as
+written. Prefer and enforce asymmetric keys in both backends.
+
+### Revocation Trade-off
+
+Local asymmetric verification is fast and removes Supabase Auth from the hot
+path. It cannot immediately detect a ban, password reset, or remote sign-out
+while an already-issued access token is still unexpired.
+
+For normal application reads, use local JWT verification. For unusually
+sensitive actions, such as billing changes, account deletion, or exporting all
+data, additionally perform a server-side current-session check or verify the
+JWT `session_id` against the active Supabase session according to the product's
+security requirements.
+
+## 5. Database Access Rules
+
+The website backend may use its own PostgreSQL connection to the same Supabase
+database. It must use the same database schema and models; it does not need to
+call the extension backend to read data.
+
+The browser must use the website backend rather than the Supabase Data API.
+The project SQL intentionally revokes Data API privileges from `anon` and
+`authenticated` for application tables.
+
+Application tables include:
+
+```text
+public.users
+public.memory_threads
+public.thread_source_links
+public.chat_turns
+public.thread_summaries
+public.manual_selections
+public.atomic_memories
+public.memory_evidence
+public.memory_embeddings
+public.processing_jobs
+public.audit_logs
+```
+
+### Authorization Examples
+
+```py
+# Correct: derive user ID from the verified JWT.
+threads = db.scalars(
+    select(MemoryThread)
+    .where(MemoryThread.user_id == current_user_id)
+).all()
+
+# Correct: authorize parent ownership before returning child records.
+thread = db.get(MemoryThread, thread_id)
+if thread is None or thread.user_id != current_user_id:
+    raise HTTPException(404, "Thread not found")
+
+memories = db.scalars(
+    select(AtomicMemory)
+    .where(AtomicMemory.thread_id == thread.id)
+).all()
+```
+
+Never implement this:
+
+```py
+# Incorrect: client-controlled user_id creates an IDOR/BOLA vulnerability.
+select(AtomicMemory).where(AtomicMemory.user_id == request.query_params["user_id"])
+```
+
+The website backend's database role may bypass RLS. RLS remains defense in
+depth, but application-level ownership checks are mandatory for a privileged
+database connection.
+
+Expose only the fields needed by the website. Paginate thread/memory lists and
+do not return raw chat turns, audit logs, embeddings, processing job payloads,
+or internal source URLs without a product requirement and explicit ownership
+check.
+
+## 6. CORS, Cookies, And Session Boundaries
+
+For the bearer-token model above:
+
+```text
+Website frontend -> Authorization header -> Website backend
+```
+
+Configure the website backend to allow only the exact website origin:
+
+```text
+https://app.example.com
+```
+
+Use `allow_credentials=false`; bearer-token requests do not need cross-origin
+cookies. Permit only the HTTP methods and headers the website actually uses.
+
+Do not try to share the extension session with the website. Their browser
+storage and origins are intentionally separate.
+
+If the website is server-rendered and its backend owns all page rendering, an
+HTTP-only cookie/BFF design can be appropriate. That is a different architecture
+and should be implemented with the website framework's supported Supabase SSR
+integration. Do not combine cookie authentication and the bearer-token model
+without a defined reason.
+
+## 7. Operational Checklist
+
+Before deploying the website:
+
+1. Confirm it uses the same Supabase project URL as the extension.
+2. Add exact production website callback URL to Supabase Redirect URLs.
+3. Add the exact website origin to the website backend CORS allowlist.
+4. Use the same `SUPABASE_JWT_AUDIENCE=authenticated` in both backends.
+5. Enforce ES256/RS256 verification with JWKS in the website backend.
+6. Use TLS for the website, API, and PostgreSQL connection.
+7. Store backend secrets in the deployment secret manager, not source control.
+8. Ensure every endpoint derives ownership from verified `sub`, not request data.
+9. Add rate limits to login-adjacent, search, export, and expensive data routes.
+10. Add audit logs for sensitive operations without logging JWTs, refresh tokens,
+    OAuth authorization codes, passwords, or database URLs.
+11. Test the matrix: new email sign-up, email confirmation, email sign-in,
+    Google account selection, expired access-token refresh, revoked session,
+    unauthorized UUID access, and pagination boundaries.
+
+## 8. Reference Files In This Repository
+
+```text
+backend/app/services/supabase_auth.py  JWT verification reference
+backend/app/api/deps.py                bearer-token dependency reference
+backend/app/db/session.py              PostgreSQL connection-pool reference
+backend/supabase-sql.sql               public user trigger, RLS, and grants
+extension/src/shared/supabase.ts       extension Supabase client reference
+extension/src/background/api.ts        bearer-token API request reference
+```
+
+## 9. Official Documentation
+
+- Supabase Auth overview: https://supabase.com/docs/guides/auth
+- Supabase PKCE flow: https://supabase.com/docs/guides/auth/sessions/pkce-flow
+- Supabase sessions and refresh tokens: https://supabase.com/docs/guides/auth/sessions
+- Supabase JWT verification: https://supabase.com/docs/guides/auth/jwts
+- Supabase signing keys: https://supabase.com/docs/guides/auth/signing-keys
+- Supabase redirect URLs: https://supabase.com/docs/guides/auth/redirect-urls
