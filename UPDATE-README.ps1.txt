# Run in PowerShell. Stop the backend first (Ctrl+C in its window).
cd D:\university-platform
tar -xf "$env:USERPROFILE\Downloads\update-attendance.zip" -C D:\university-platform
npm install qrcode@1 -w backend
npm install -D "@types/qrcode" -w backend
cd backend
npx prisma migrate dev --name attendance_engine
npm run seed
cd ..\mobile
npx expo install expo-camera expo-location
cd ..
npm run dev:backend
