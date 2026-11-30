# Email (Brevo) and file storage (Backblaze B2). Install update-appeals first. Back up. Stop the backend (Ctrl+C).
cd D:\university-platform
tar -xf "$env:USERPROFILE\Downloads\update-email-storage.zip" -C D:\university-platform
npm install @aws-sdk/client-s3 -w backend
cd backend
npx prisma migrate dev --name reset_attempts
cd ..
npm run dev:backend
# Then put the settings in Render (Environment tab). NEVER paste the keys into chat or into Git:
#   BREVO_API_KEY, MAIL_FROM_EMAIL, MAIL_FROM_NAME
#   STORAGE_DRIVER=b2, B2_ENDPOINT, B2_REGION, B2_BUCKET, B2_KEY_ID, B2_APP_KEY
# On Render: run "npx prisma migrate deploy" against the production database before pushing the code.
