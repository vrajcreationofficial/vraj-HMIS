========================================================================
VRAJ CREATION – SUPPLIER & INDENT MANAGEMENT SYSTEM
Setup & Deployment Guide
========================================================================

PROJECT STRUCTURE
-----------------
vraj-supplier-management/
├── index.html          (Frontend UI, login, dashboard, modals, print area)
├── style.css           (Vraj Creation light theme, responsive layout, A4 print)
├── app.js              (Complete Vanilla JS frontend logic)
├── config.js           (API URL & application configuration)
├── assets/
│   └── vraj-logo.webp  (Vraj Creation brand logo)
├── backend/
│   └── Code.gs         (API-only Google Apps Script backend)
└── README.txt          (This guide)

1. GOOGLE SHEETS & APPS SCRIPT BACKEND SETUP
--------------------------------------------
1. Open your Google Sheet database (or create a new blank Google Sheet).
2. Go to Extensions -> Apps Script.
3. Replace the default Code.gs content with `backend/Code.gs` from this ZIP.
4. (Optional) In Project Settings -> Script Properties, add:
   - DB_ID: Your Google Sheet ID (if Code.gs is standalone)
   - WHATSAPP_TOKEN: WhatsApp Business Cloud API Permanent Token
   - WHATSAPP_PHONE_ID: WhatsApp Business Phone Number ID
5. Run the `setup()` function once from the Apps Script Editor to
   automatically create all required sheets (Users, Indents, Submissions,
   Notifications, Sessions, ActivityLogs, ShippingLabels, Settings) without
   erasing any existing data.
6. Click Deploy -> Manage deployments -> Edit (or New deployment):
   - Type: Web App
   - Execute as: Me
   - Who has access: Anyone
   (When updating later, always edit the existing deployment and choose
   "New version" so the deployed URL remains unchanged.)

2. APPROVING THE FIRST ADMIN ACCOUNT
------------------------------------
1. Open the website and click "Register as Admin".
2. Complete all fields and capture/upload a live profile photo.
3. In your Google Sheet, click the custom menu:
   Vraj Creation -> Approve First Pending Admin
   (Or run `approveFirstAdmin()` inside the Apps Script Editor.)
4. You can now sign in as Admin and approve all future Admins & Suppliers
   directly from the dashboard.

3. GITHUB PAGES FRONTEND HOSTING
--------------------------------
1. Create a GitHub repository (e.g. `vraj-supplier-management`).
2. Upload `index.html`, `style.css`, `app.js`, `config.js`, and `assets/`.
3. Go to Settings -> Pages -> Source: Deploy from a branch (`main`, `/root`).
4. Your frontend is ready and uses relative paths (`./`) so it works inside
   any GitHub Pages subdirectory.

4. VERIFICATION NOTES
---------------------
- Frontend HTML/CSS/JS syntax and ZIP packaging were built and verified.
- Live end-to-end Google Apps Script Web App calls, Google Drive private
  uploads, MailApp email delivery, and WhatsApp Cloud API delivery require
  your live Google account permissions and deployment to verify.
