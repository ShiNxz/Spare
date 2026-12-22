/**
 * The product's name, the same in Hebrew text. Change it here, in public/offline.html, public/sw.js and template/spare.
 * It is also the SMS sender, so it has to stay 3-11 Latin letters, digits and spaces.
 */
export const BRAND_NAME = 'Spare'
export const BRAND_SLUG = 'spare'
export const VERSION = '0.1.0'
/** Default VAPID contact when VAPID_SUBJECT is not set: push services want some https address. */
export const PRODUCTION_URL = 'https://spare.invalid'
