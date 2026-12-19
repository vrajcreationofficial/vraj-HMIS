/**
 * Vraj Creation – Supplier & Indent Management System
 * Frontend Configuration
 */
window.VRAJ_CONFIG = {
  API_VERSION: "supplier-v2",
  APP_NAME: "Vraj Creation",
  SYSTEM_NAME: "Supplier & Indent Management System",
  // Primary deployed Google Apps Script Web App API URL
  API_URL: "https://script.google.com/macros/s/AKfycbwM9lVdDxzS2hQ0setV44yGuAbOv2ONRN_9FTlY6cv5oO3Pbx6-_9_5qglzhMMs_zbV/exec",
  REQUEST_TIMEOUT_MS: 120000,
  TIMEZONE: "Asia/Kolkata",
  CURRENCY_SYMBOL: "₹",
  CURRENCY_LOCALE: "en-IN",
  PAGE_SIZE: 25,
  MAX_IMAGE_WIDTH: 1280,
  MAX_IMAGE_QUALITY: 0.78,
  MAX_FILE_SIZE_MB: 5,
  SUPPLIER_CATEGORIES: [
    "Wooden Supplier",
    "Resin Supplier",
    "Iron Supplier",
    "Painter",
    "Packer"
  ],
  MANUFACTURING_CATEGORIES: [
    "Wooden Supplier",
    "Resin Supplier",
    "Iron Supplier"
  ],
  WORKFLOW_STATUSES: [
    "Assigned",
    "Work in Progress",
    "Submitted for Approval",
    "Pending Admin Approval",
    "Approved",
    "Rejected",
    "Correction Required",
    "Painter Assigned",
    "Painting in Progress",
    "Painting Approval Pending",
    "Packing Assigned",
    "Packing in Progress",
    "Final Approval Pending",
    "Completed",
    "Removed"
  ],
  LOGO_PATH: "./assets/vraj-logo.webp"
};