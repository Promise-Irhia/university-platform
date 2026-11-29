# University Platform - Phase 1 backend

Contains: auth (register/login/refresh/logout/password reset), roles + permissions,
automatic ID generation, faculties/departments/programmes, student/lecturer admin,
account suspension, hash-chained audit log.

NOT included yet: mobile apps, MFA, course registration, attendance, results, integrations/sync.

## Install and run (needs Node 20+ and a free Neon database)

1. Create a Neon project. Copy BOTH connection strings
   (pooled -> DATABASE_URL, direct -> DIRECT_URL).
2. In this folder:

       cp backend/.env.example backend/.env        (Windows: copy backend\.env.example backend\.env)
       npm install
       npm run gen:secret -w backend

   Open backend/.env, paste the two Neon strings, paste the generated secret
   as JWT_ACCESS_SECRET, and set INSTITUTION_* and ADMIN_*.

3. Create the tables and the first admin (first run only):

       npm run setup

4. Start the API:

       npm run dev:backend

5. Open http://localhost:3000/health  ->  {"status":"ok"}

## Try it

    curl -X POST localhost:3000/auth/login -H "Content-Type: application/json" \
      -d '{"email":"admin@example.com","password":"ChangeThisPassword123"}'

    curl localhost:3000/admin/id-config -H "Authorization: Bearer <accessToken>"
    curl localhost:3000/admin/audit-logs/verify -H "Authorization: Bearer <accessToken>"

    curl -X POST localhost:3000/auth/register -H "Content-Type: application/json" \
      -d '{"email":"s@example.com","password":"LongPassword123","firstName":"Ada","lastName":"Obi"}'

## Tests

    npm test            # unit tests, no database
    npm run test:db     # ID-generation concurrency test (uses your Neon database)
