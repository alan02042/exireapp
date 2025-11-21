
# Exire - Your NextJS Social Adventure App

This is a NextJS application built with Firebase, ready to be deployed.

## Getting Started

To run the application locally for development, use the command:
`npm run dev`

This will start the Next.js development server and connect to the local Firebase Emulators if configured.

## Preparing for Live Deployment

Before deploying your application to a live environment, please complete the following checklist:

### 1. Firebase Project Setup

*   **Create Firestore Database**: In the [Firebase Console](https://console.firebase.google.com/), navigate to the **Firestore Database** section for your project. If you see a "Create database" button, you must complete this setup. Choose **Native Mode** and select a server location. The application will not work without a database.
*   **Enable APIs**: Ensure the **Cloud Firestore API** and **Identity Platform API** (for Firebase Authentication) are enabled in your Google Cloud project. They usually are by default. If you use location search, ensure the **Places API** is also enabled.

### 2. Environment Variables & Secrets

Your live application needs credentials to connect to Firebase services.

*   **Client-Side Variables**: Create a `.env.local` file in the root of your project (if it doesn't exist) and add all the necessary public Firebase variables. These can be found in your Firebase project settings under "General".
    ```
    NEXT_PUBLIC_FIREBASE_API_KEY=...
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=...
    NEXT_PUBLIC_FIREBASE_PROJECT_ID=...
    NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=...
    NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=...
    NEXT_PUBLIC_FIREBASE_APP_ID=...
    NEXT_PUBLIC_RECAPTCHA_SITE_KEY=...
    ```

*   **Server-Side Secrets**: For server-side operations (like user management or future admin tasks), you need to provide service account credentials securely. In Firebase App Hosting, these are configured as secrets. The `apphosting.yaml` file is already set up to look for `FIREBASE_CLIENT_EMAIL` and `FIREBASE_PRIVATE_KEY`. You must create these secrets in Google Secret Manager and grant the App Hosting service account access to them.

### 3. Review Security Rules

The `firestore.rules` file contains the database security rules. We have implemented a comprehensive set of rules, but you should review them to ensure they match your final security requirements.

## Deployment

Once all the setup steps are complete, you can deploy the application using the Firebase CLI.

1.  **Login to Firebase**:
    `firebase login`

2.  **Select your project**:
    `firebase use YOUR_PROJECT_ID`

3.  **Deploy**:
    `firebase deploy`

This command will build your Next.js application for production and deploy it to Firebase App Hosting.
