# Serving a Worker on a Wix-registered domain

Research note, verified on 2026-12-06 against Wix Help Center and Cloudflare developer documentation. Every claim below has a primary-source URL at the end. Items I could not confirm from a primary source are marked **UNVERIFIED**.

**Verdict:** yes, but not by CNAME. A domain bought inside a Wix account can keep Wix as its registrar while pointing at Cloudflare, because Wix exposes custom nameservers on every domain it sells. You change the two nameservers at Wix, the zone goes active on Cloudflare, then you attach the Worker as a Custom Domain for the apex and (separately) for `www`. No Wix plan is required for this, and no transfer to Cloudflare Registrar is required. A CNAME to `*.workers.dev` is not a shortcut: it does not work for the apex, and it does not work over HTTPS for a subdomain either.

---

## 1. Can a Wix-registered domain use Cloudflare's nameservers?

Yes. Wix's own documentation says so explicitly: "You can use custom nameservers from another DNS provider and keep your domain registered at Wix. For example, if you use a service like Cloudflare for security." The same article answers the obvious follow-up — "Do I need to transfer my domain away from Wix to use another DNS provider?" — with "No. You can keep your domain registered at Wix and use custom nameservers."

Path in the Wix dashboard:

1. **Domains** (`manage.wix.com/account/domains`).
2. **Domain Actions** icon next to the domain → **Manage DNS records**.
3. Scroll to the **Nameservers** section.
4. **Use custom nameservers**.
5. Enter the two nameservers Cloudflare assigned, in **Nameserver 1** and **Nameserver 2**. Wix requires both.
6. Tick the confirmation checkbox → **Switch nameservers**.

Two preconditions from the same article: the domain must be **unassigned** from any Wix site first (**Domain Actions → Unassign from this site**), and you should **export the DNS records** first (**Manage DNS records** has an export) because after the switch Wix no longer manages the zone. Reset path if you change your mind: same screen → **Reset to Wix**.

Plan/subscription requirements: none documented. Wix treats a domain and a site plan as "two different subscription services" — the domain is its own subscription, and a plan is only needed to *assign* a domain to a Wix-hosted site. Since the site here is not on Wix, the site-plan requirement does not apply. The domain subscription itself must stay paid up, since that is what keeps the registration alive. Nothing in the nameserver article conditions on a plan.

Gotcha specific to Wix: DNSSEC. Wix sells "Private registration and DNSSEC" as a domain add-on, and Cloudflare requires DNSSEC to be off at the registrar before a nameserver switch ("Changing nameservers while DNSSEC is active can cause your domain to become unreachable"). If DNSSEC was bought, turn it off first at **Domain Actions → Edit contact info → Show more → Privacy and DNSSEC protection → Turn off protection**, and wait for the DS removal to propagate.

---

## 2. Can a CNAME to `*.workers.dev` replace the nameserver change?

No. It looks tempting because Wix *does* let you point a domain at an external host with plain A/CNAME records instead of moving nameservers, and it even documents an A record for the root plus a CNAME for `www`. That pattern works for hosts that terminate their own TLS on a stable IP. It does not work for `workers.dev`.

Two independent reasons.

**TLS.** A `workers.dev` hostname only has a certificate for `workers.dev` and `*.workers.dev`. Cloudflare's edge will not present a certificate for your hostname, because your hostname is not in a zone Cloudflare manages on your behalf. I verified this directly rather than inferring it: a TLS handshake to a live `*.workers.dev` host with the correct SNI succeeds and returns SAN `*.seifsheikhelarab.workers.dev`; the same host with an unrelated SNI fails the handshake outright (`error:10000410:SSL routines:OPENSSL_internal:SSLV3_ALERT_HANDSHAKE_FAILURE`). So a `www` CNAME to `*.workers.dev` resolves in DNS and then dies at the handshake. The exact browser error string is **UNVERIFIED**; the handshake failure is not.

**Cross-account CNAME ban.** If the DNS were hosted on Cloudflare instead, a proxied CNAME towards a hostname in a different Cloudflare account is prohibited and returns Error 1014 ("CNAME Cross-User Banned"). `workers.dev` is Cloudflare's own zone, not yours. Whether the specific `workers.dev` case returns 1014 verbatim is **UNVERIFIED**, but the rule that a CNAME cannot cross Cloudflare accounts is documented.

**At the apex** there is a third problem, and it is a DNS standard rather than a Cloudflare policy: a CNAME cannot coexist with other records at the same name (RFC 1034 §3.6.2, RFC 1912 §2.4). An apex needs NS and SOA, and usually MX and TXT. That is exactly why Cloudflare built CNAME flattening — "allows you to use a CNAME record at your zone apex" — which only exists inside a Cloudflare zone. Wix's record editor takes a host name per record and documents leaving it blank for `@` on A records; whether it rejects a blank-host CNAME outright is **UNVERIFIED**, but the apex CNAME is broken by the standard regardless of whether the UI allows it.

Cloudflare also does not recommend resting production on `workers.dev` at all: it "is treated as a Free website and is intended for personal or hobby projects that aren't business-critical", and production Workers should run on a route or custom domain.

So the CNAME path is a dead end. Moving nameservers is the path.

---

## 3. Transfer-out path (and why it is unnecessary)

Not needed. The nameserver change in §1 keeps Wix as registrar and gives Cloudflare the DNS. Transferring the registration only changes who bills you for renewals and who holds the EPP code; it does not unlock any capability you need here.

If it is ever wanted, the documented path is:

1. **Domains** → **Domain Actions** → **Transfer away from Wix**.
2. Review → **Transfer Domain** → **I Still Want to Transfer**.
3. Wix emails the transfer authorization code (EPP code) to the domain's registrant contact address.
4. Enter that code at the gaining registrar and confirm the transfer email.

Preconditions and timings, per Wix and Cloudflare:

- The domain must be unlocked. Wix lists unlocking as a prerequisite but its own step list does not show a separate unlock toggle, so where that control lives in the current UI is **UNVERIFIED**.
- ICANN 60-day lock applies to three events, and Wix cannot override it: 60 days after registration, 60 days after a registrant contact change, 60 days after a previous transfer.
- Transfers take up to about 7 days at Wix's end; Cloudflare says up to 10 days total, roughly 30 minutes of actual work.
- Cost: Wix charges nothing to release the domain. The gaining registrar charges its transfer fee, and most transfers (`.com` included) add a one-year extension. `.uk` moves by IPS tag instead of EPP and typically has no fee.
- Cloudflare Registrar additionally requires the domain to be **active on Cloudflare first** and to use Cloudflare for authoritative DNS — "You cannot use another DNS provider while registered with Cloudflare" — plus a verified account email and a payment method on file.
- Mail breaks during the move unless MX records are re-added at the new DNS host. Wix says this explicitly for its own transfer flow; the same applies to a nameserver move.

Since §1 already gives you Cloudflare DNS, transferring is optional housekeeping.

---

## 4. What Cloudflare's docs actually require for a Worker custom domain

A **Custom Domain** is a route to a hostname "within a Cloudflare zone where the Worker is the origin". The prerequisites are stated as a two-item list: "An active Cloudflare zone" and "A Worker to invoke", with the caution: "You cannot create a Custom Domain on a hostname with an existing CNAME DNS record or on a zone you do not own." Cloudflare's Worker migration guides put the same constraint in one sentence: "Workers Custom Domains support domains whose DNS is managed by Cloudflare."

Creating one is a no-DNS-work operation: Cloudflare "will create DNS records and issue necessary certificates on your behalf", and it "will also generate an Advanced Certificate on your target zone for your target hostname" — no Advanced Certificate Manager subscription needed for that generated certificate. Custom Domains match the hostname exactly, so the apex and `www` are two separate entries: "a Worker attached to `example.com` will not receive requests sent to `www.example.com`, and vice versa."

In `wrangler` config the flag is per-pattern:

```jsonc
{
  "routes": [
    { "pattern": "example.com", "custom_domain": true },
    { "pattern": "www.example.com", "custom_domain": true }
  ]
}
```

Dashboard equivalent: **Workers & Pages → (select Worker) → Settings → Domains & Routes → Add → Custom Domain**.

**Routes** are the alternative and have a stricter prerequisite: they need an active zone *and* a DNS record for the hostname already proxied by Cloudflare (orange cloud). Routes are for Workers that sit in front of an origin server; when the Worker is the origin, Cloudflare says use Custom Domains. Neither Routes nor Custom Domains can be created from a zone that is not on Cloudflare — which is the whole reason for §1.

**Zone activation**, i.e. the nameserver step: add the domain at **Domains → Onboard a domain**, pick a plan (Free is fine), review the imported DNS records, then set the two assigned Cloudflare nameservers at the registrar. The zone reads **Pending Nameserver Update** until the parent zone delegates to those nameservers, and while pending it "is still not active and cannot be used to proxy traffic". Wix says allow up to 48 hours for propagation; Cloudflare says wait up to 24 hours for the registrar update. Free-plan zones that stay pending past 28 days are auto-deleted.

**Certificate timing:** on a full setup the Universal certificate arrives "within 15 minutes to 24 hours of domain activation", covering the apex and first-level subdomains. Until it is active, HTTPS on the new hostname fails. Proxied records are required for the certificate to be presented.

---

## 5. Recommended path

Ordered, with the exact UI names:

1. **In Wix — inventory the DNS.** **Domains → Domain Actions → Manage DNS records**. Export the records. Note every MX, SPF, DKIM, DMARC, verification TXT and any existing `www` CNAME. Mail will break if these are not recreated.
2. **In Wix — free the domain.** If the domain is assigned to a Wix site, **Domain Actions → Unassign from this site**. Wix requires this before a nameserver change. The domain subscription stays; the site plan (if any) is untouched.
3. **In Wix — DNSSEC off, if it was bought.** **Domain Actions → Edit contact info → Show more → Privacy and DNSSEC protection → Turn off protection**.
4. **In Cloudflare — add the zone.** **Domains → Onboard a domain**, enter the apex, choose Free, let the quick scan import records. Then **DNS → Records** and fix the scan: recreate the mail and verification records from step 1, and delete Wix's parking A/CNAME records that no longer apply.
5. **In Cloudflare — read the two assigned nameservers** on the zone **Overview** page (also in the activation email). They cannot be chosen.
6. **In Wix — set them.** **Manage DNS records → Nameservers → Use custom nameservers**, both fields, confirm, **Switch nameservers**.
7. **Wait for Active.** Zone **Overview** should flip from Pending Nameserver Update to Active, usually minutes to a few hours. Do not add the Custom Domain before this, and expect up to 48 hours worst case at Wix's end.
8. **Deploy the Worker, then attach the hostnames.** Either `wrangler deploy` with the two `custom_domain: true` route entries, or **Workers & Pages → Worker → Settings → Domains & Routes → Add → Custom Domain** for `example.com`, then again for `www.example.com`.
9. **Pick one canonical host and redirect the other.** Custom Domains are exact-match, so either add both as Custom Domains pointed at the same Worker, or add one and use a Cloudflare redirect rule for the other. For the redirecting hostname, add a proxied placeholder `A` record to `192.0.2.0` (or `AAAA` to `100::`) so the rule has something to intercept.
10. **Verify.** `dig NS example.com` shows the Cloudflare pair; `curl -I https://example.com` and `https://www.example.com` return the Worker; the certificate is issued and valid.

Gotchas worth knowing before starting:

- **Mail is the real risk.** Wix hosts mailboxes and mail routing for its domains, and both stop the moment the nameservers move. Recreate MX/SPF/DKIM/DMARC at Cloudflare *before* or immediately after the switch, and expect a window where mail is queued or bounced.
- **A Wix site on the domain dies.** Any Wix site connected to that domain stops being served, and Wix's SSL certificate for it stops renewing. That is intended here, but it is not reversible by clicking around in the site editor — it needs the nameservers moved back.
- **Propagation.** Up to 48 hours, in both directions. Old records can keep being served from resolver caches, so a "site not found" or a stale Wix page during that window is normal, not a misconfiguration.
- **Certificate delay.** Up to 24 hours after activation for Universal SSL, and a Custom Domain's own certificate is issued asynchronously. Expect a brief `ERR_SSL_VERSION_OR_CIPHER_MISMATCH`-class failure right after attaching the hostname.
- **Don't leave a CNAME in place.** A Custom Domain refuses to attach to a hostname that already has a CNAME record. Delete the Wix-era CNAME (and any imported one) before adding the Custom Domain.
- **Deleting a Custom Domain leaves its certificate behind.** Cloudflare does not delete the generated Advanced Certificate automatically; it must be removed under **SSL/TLS → Edge Certificates**.
- **Free-plan pending zones are deleted after 28 days.** If Wix has not picked up the nameserver change, finish it or re-add the zone.

---

## Sources

Wix Help Center (all fetched 2026-12-06; `.md` variants of the same article URLs):

- Changing Nameserver (NS) Records for a Wix Domain — https://support.wix.com/en/article/changing-nameserver-ns-records-for-a-wix-domain
- Connecting a Wix Domain to an External Site via Pointing — https://support.wix.com/en/article/connecting-a-wix-domain-to-an-external-site
- Managing DNS Records in Your Wix Account — https://support.wix.com/en/article/managing-dns-records-in-your-wix-account
- Adding or Updating CNAME Records in Your Wix Account — https://support.wix.com/en/article/adding-or-updating-cname-records-in-your-wix-account
- Unassigning a Domain from Your Site — https://support.wix.com/en/article/unassigning-a-domain-from-your-site
- Transferring Your Wix Domain Away from Wix — https://support.wix.com/en/article/transferring-your-wix-domain-away-from-wix-2477749
- ICANN's 60 Day Lock Policy — https://support.wix.com/en/article/icanns-60-day-lock-policy
- About Domain Propagation — https://support.wix.com/en/article/about-domain-propagation
- Purchasing a Domain vs. Purchasing a Site Plan — https://support.wix.com/en/article/purchasing-a-domain-vs-purchasing-a-premium-plan
- Connecting a Domain Purchased from Wix — https://support.wix.com/en/article/connecting-a-domain-purchased-from-wix
- Activating DNSSEC for a Wix Domain — https://support.wix.com/en/article/activating-dnssec-for-a-wix-domain
- Connecting a Subdomain to an External Resource — https://support.wix.com/en/article/connecting-a-subdomain-to-an-external-resource

Cloudflare docs (all fetched 2026-12-06):

- Custom Domains — https://developers.cloudflare.com/workers/configuration/routing/custom-domains/
- Routes — https://developers.cloudflare.com/workers/configuration/routing/routes/
- Routes and domains (workers.dev is a Free website, not for production) — https://developers.cloudflare.com/workers/configuration/routing/
- workers.dev — https://developers.cloudflare.com/workers/configuration/routing/workers-dev/
- Set up a primary zone (Full setup) — https://developers.cloudflare.com/dns/zone-setups/full-setup/setup/
- Zone status — https://developers.cloudflare.com/dns/zone-setups/reference/domain-status/
- Zone stuck in Pending Nameserver Update — https://developers.cloudflare.com/dns/zone-setups/troubleshooting/pending-nameservers/
- Enable Universal SSL certificates (15 minutes to 24 hours) — https://developers.cloudflare.com/ssl/edge-certificates/universal-ssl/enable-universal-ssl/
- Universal SSL — https://developers.cloudflare.com/ssl/edge-certificates/universal-ssl/
- Advanced certificates — https://developers.cloudflare.com/ssl/edge-certificates/advanced-certificate-manager/
- CNAME flattening — https://developers.cloudflare.com/dns/cname-flattening/
- DNS record types (CNAME semantics) — https://developers.cloudflare.com/dns/manage-dns-records/reference/dns-record-types/
- Error 1014: CNAME Cross-User Banned — https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-1xxx-errors/error-1014/
- Transfer your domain to Cloudflare — https://developers.cloudflare.com/registrar/get-started/transfer-domain-to-cloudflare/
- React Router on Workers (framework guide) — https://developers.cloudflare.com/workers/framework-guides/web-apps/react-router/
- Redirect from www to root / root to www — https://developers.cloudflare.com/rules/url-forwarding/examples/redirect-www-to-root/

Standards:

- RFC 1034 §3.6.2 — https://www.rfc-editor.org/rfc/rfc1034.txt
- RFC 1912 §2.4 — https://www.rfc-editor.org/rfc/rfc1912.txt

Direct observation (2026-12-06, read-only TLS probe, no writes were made):

- TLS handshake to a live `*.workers.dev` host with matching SNI → success, SAN `DNS:seifsheikhelarab.workers.dev, DNS:*.seifsheikhelarab.workers.dev`.
- Same host, unrelated SNI → handshake failure, `OPENSSL_internal:SSLV3_ALERT_HANDSHAKE_FAILURE`.
