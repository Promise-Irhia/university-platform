# Attendance appeals (PowerShell). Back up first. Stop the backend (Ctrl+C).
cd D:\university-platform
tar -xf "$env:USERPROFILE\Downloads\update-appeals.zip" -C D:\university-platform
cd backend
npx prisma migrate dev --name attendance_appeals
cd ..
npm run dev:backend
# then reload the app on the phone. On Render: run "npx prisma migrate deploy" against the production database first, then push the code.
# Optional setting: how many days after a class a student may appeal. Default 7. Stored as Institution settings: attendancePolicy.appealWindowDays
