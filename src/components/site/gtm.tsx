/**
 * Google Tag Manager, rendered by the root layout in the server HTML of every public
 * page: GoogleTagManagerHead goes right after <head> (Google's current install
 * snippet), GoogleTagManagerNoscript right after <body>.
 *
 * Google Consent Mode v2 keeps it cookie-free until the visitor accepts: consent
 * defaults to "denied" when the site requires consent, and the cookie banner
 * (consent.tsx) sends a consent "update" on Accept or Decline. A choice already
 * stored in this browser is applied before GTM loads.
 */
export function GoogleTagManagerHead({ id, requireConsent }: { id: string; requireConsent: boolean }) {
  if (!id) return null;
  const init =
    `window.dataLayer = window.dataLayer || [];\n` +
    `function gtag(){dataLayer.push(arguments);}\n` +
    `(function(){var c=null;try{c=localStorage.getItem('cookie-consent');}catch(e){}` +
    `var v=(c==='granted'||(${requireConsent ? "false" : "true"}&&c!=='denied'))?'granted':'denied';` +
    `gtag('consent','default',{ad_storage:v,ad_user_data:v,ad_personalization:v,analytics_storage:v,wait_for_update:500});})();\n` +
    // The gtm.js event is what Tag Manager's Initialization / Container Loaded / All Pages triggers fire on.
    `dataLayer.push({'gtm.start':new Date().getTime(),event:'gtm.js'});`;
  return (
    <>
      {/* Consent defaults must reach the dataLayer before the container runs. */}
      <script id="gtm-init" dangerouslySetInnerHTML={{ __html: init }} />
      <script async src={`https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(id)}`} />
    </>
  );
}

export function GoogleTagManagerNoscript({ id }: { id: string }) {
  if (!id) return null;
  return (
    <noscript>
      <iframe
        src={`https://www.googletagmanager.com/ns.html?id=${encodeURIComponent(id)}`}
        height="0"
        width="0"
        style={{ display: "none", visibility: "hidden" }}
        title="Google Tag Manager"
      />
    </noscript>
  );
}
