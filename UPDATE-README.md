# Course of study at sign-up (matric auto-detect)

Stop the backend (Ctrl+C), then:

    cd /d D:\university-platform
    tar -xf "%USERPROFILE%\Downloads\update-programme.zip"
    cd backend
    npx prisma migrate dev --name programme_matric_code
    npx ts-node --transpile-only prisma/seed-demo.ts
    cd ..
    npm run dev:backend

Reload the app on the phone (shake the phone > Reload, or press r in the Expo terminal).

Set a matric code on a real programme (admin token needed):

    curl -X PATCH http://localhost:3000/admin/programmes/PROGRAMME_ID -H "Authorization: Bearer TOKEN" -H "Content-Type: application/json" -d "{\"matricCode\":\"CEG\"}"
