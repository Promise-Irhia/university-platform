// Set in mobile/.env (the setup script writes it). Never put secrets here.
export const API_URL = (process.env.EXPO_PUBLIC_API_URL || 'http://localhost:3000').replace(/\/$/, '');
// Leave empty in Expo Go: every role can sign in and is routed to its own app.
// A role-locked build (e.g. EXPO_PUBLIC_APP_ROLE=STUDENT) only accepts that role.
export const APP_ROLE = (process.env.EXPO_PUBLIC_APP_ROLE || '') as '' | 'STUDENT' | 'LECTURER' | 'ADMIN';
