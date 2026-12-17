# Serving a Worker on a Hostinger-registered domain

Research note, verified on 2026-12-06 against Hostinger's support knowledge base and Cloudflare developer documentation. Every claim below has a primary-source URL at the end. Items I could not confirm from a primary source are marked **UNVERIFIED**.

**Verdict:** yes, and the same way as the Wix case — change the nameservers, do not try to CNAME at `workers.dev`. A domain registered at Hostinger can be pointed at Cloudflare while Hostinger stays the registrar: hPanel exposes a plain "Change Nameservers" control that accepts up to four nameservers, and Hostinger documents the operation as free and independent of any hosting or domain plan. Hostinger goes one step further than Wix in that it actually supports an apex alias (hPanel stores a `@` CNAME as an `ALIAS` record), so the apex *can* be pointed at another hostname without moving DNS. That still does not make `*.workers.dev` work: DNS resolves, TLS fails, because Cloudflare only presents a certificate for hostnames that belong to a Cloudflare zone. A transfer to Cloudflare Registrar is not needed for any of this.

---

## 1. Can a Hostinger-registered domain use Cloudflare's nameservers?

Yes. Hostinger's own article on the subject is a first-class feature, not a workaround: "Changing nameservers for a domain registered at Hostinger points the domain to another service and moves its DNS zone management to that service." The same article states the operation is free and takes effect within 24 hours, and that afterwards "any further DNS changes should be done there".

Path in hPanel:

1. **Domains** in the left sidebar (`hpanel.hostinger.com/domains`), then click the domain — or click **Manage** next to it in the list.
2. Open **DNS / Nameservers**.
3. On the **DNS records** tab, click **Change Nameservers**.
4. Choose **Change nameservers** (not **Use Hostinger nameservers**).
5. Enter the two nameservers Cloudflare assigned. The form accepts "up to 4 nameservers"; enter exactly the pair Cloudflare shows on the zone **Overview** page or in the activation email.
6. **Save**. Hostinger warns that "changing nameservers will transfer your DNS Zone management to the new service provider", that propagation takes up to 24 hours, and that during that window "your website and domain management may be temporarily unavailable".

Requirements and restrictions actually documented:

- **No plan or subscription requirement.** Nothing in the nameserver article conditions the change on a hosting plan, and the transfer article calls the nameserver route "free". The domain registration itself must be alive — the domain must be active, not expired or suspended — but that is renewal, not a plan.
- **Premium DNS is irrelevant here.** Hostinger sells a separate paid DNS hosting product; its own tutorial says "If your domain uses Hostinger nameservers, you can edit its DNS records with Hostinger DNS Zone Editor; premium DNS is a separate service." The free zone editor already covers A, AAAA, CNAME, MX and TXT. You are leaving Hostinger DNS anyway.
- **The domain must be registered at Hostinger on your account.** If the domain appears in hPanel as an *external* domain (registered elsewhere), hPanel will not change its nameservers — you would do that at the real registrar. Not the case here.
- **.de needs a DENIC predelegation check** before the nameserver change, per Hostinger's own note. Other ccTLDs have their own quirks (`.ru` EPP codes are only available through support; `.uk` moves by IPS tag rather than EPP, which matters for §3, not for a nameserver change).
- **Hostinger Website Builder / AI Builder does not force the domain to stay on Hostinger DNS.** Hostinger documents pointing a domain at the builder either by nameservers or manually with DNS records, and documents pointing a Hostinger domain at 21 external platforms. There is no "unassign from site" gate like Wix's — but the connected site does stop being served the moment the zone moves, and Hostinger's SSL for it stops renewing. If the domain is bound to a builder site you still want, this is the real cost.
- **Domain Shield adds a 2FA approval step.** If Domain Shield is enabled, hPanel requires two-factor approval for "transfers, deletions, and nameserver changes". Have the second factor to hand or the Save will stall.
- **The ICANN 60-day lock does not apply to a nameserver change.** Hostinger lists it only as a precondition for transferring the registration out (§3). Nothing in the nameserver article mentions it.

**DNSSEC must be turned off first.** Cloudflare is explicit: "If your domain has DNSSEC active, you must turn it off at your registrar before replacing nameservers. Changing nameservers while DNSSEC is active can cause your domain to become unreachable." Hostinger's DNSSEC records live under **Domains → (domain) → DNS / Nameservers → DNSSEC**, as DS-style values (key tag, algorithm, digest type, digest) that you "add" or delete. Hostinger's article even confirms the model: the values "must be generated by the provider where your domain is pointing via nameservers", and it uses Cloudflare as its example. So: delete any existing DNSSEC record there, wait for the DS removal to clear resolvers, then change nameservers. After the zone is active on Cloudflare, DNSSEC can be re-enabled with Cloudflare's DS values added back in that same hPanel tab.

---

## 2. Can Hostinger DNS host the zone and point at the Worker instead?

Partly — and the part that matters still fails.

**Apex.** Hostinger does support an apex alias, which Wix does not. Its CNAME article says: to point the root domain at another domain, "use an ALIAS record". The mechanism is documented in the CNAME-vs-ALIAS article: you add a record of type **CNAME** with **Name** `@` (or `domain.tld`) and a hostname target, and hPanel converts it — "Once the CNAME record is saved, it will appear as ALIAS (because a CNAME can't be used with root (@) domains)". Hostinger then resolves the target itself and serves A records: "ALIAS records resolve to the IP address of the target domain." That is provider-side flattening, functionally the same idea as Cloudflare's CNAME flattening. The DNS standard reason is unchanged: a CNAME cannot coexist with the NS and SOA records an apex must have (RFC 1034 §3.6.2, RFC 1912 §2.4), which is why the record is flattened instead of served.

**`www`.** A normal CNAME at `www` to any hostname is supported and routine. Hostinger's CNAME article documents exactly that shape and notes the `www` CNAME may interact with Hostinger CDN, so disable the CDN first if it is on.

So both hostnames *can* be aimed at a hostname target from Hostinger DNS. The problem is not DNS. It is the certificate.

**Why a CNAME/ALIAS to `*.workers.dev` fails.** A `workers.dev` certificate covers only `workers.dev` and `*.<account-subdomain>.workers.dev`. Cloudflare's edge selects a certificate from the SNI the client sends. If that SNI is a hostname that Cloudflare holds a certificate for, the handshake succeeds — and if it is not, the handshake is refused outright. I re-verified this today against a live Worker host rather than inferring it:

- Correct SNI (`ace.seifsheikhelarab.workers.dev`) → certificate with SAN `DNS:ace.seifsheikhelarab.workers.dev, DNS:*.ace.seifsheikhelarab.workers.dev`.
- Arbitrary SNI that no Cloudflare zone owns (`qqq-nonexistent-9f3a2b.invalid`) → `sslv3_read_bytes:ssl/tls alert handshake failure:SSL alert number 40`, no peer certificate.
- A hostname that *is* a Cloudflare zone (`example.com`, whose NS are `hera.ns.cloudflare.com` / `elliott.ns.cloudflare.com`) → Cloudflare happily presents a valid `example.com` certificate, because that zone has one. This is the proof that selection is per-hostname-in-a-zone, not per-IP: the IP answering is the Worker's, and it still serves someone else's certificate when asked for someone else's zone.

Your apex or `www` on Hostinger DNS is not on Cloudflare, so at handshake time Cloudflare has no certificate for it. The browser sees a hostname with no matching certificate and the connection dies before any HTTP request exists. Pointing DNS at the Worker therefore produces "site can't provide a secure connection"-class failure, not a Worker response. The exact browser error string is **UNVERIFIED**; the handshake failure is not.

**Error 1014 does not apply on Hostinger DNS.** The "CNAME Cross-User Banned" rule is a Cloudflare-zone rule: "A CNAME record between domains in different Cloudflare accounts is prohibited", resolvable only via Cloudflare for SaaS. Hostinger is not a Cloudflare zone, so a CNAME there is just DNS and never reaches that check. The failure mode is TLS, one layer earlier. If you *did* move DNS to Cloudflare and left a CNAME to `workers.dev`, you would then hit 1014 instead — `workers.dev` is Cloudflare's own zone, not yours.

Cloudflare also does not want production on `workers.dev` at all: the subdomain "is treated as a Free website and is intended for personal or hobby projects that aren't business-critical", and production Workers should run on a route or custom domain.

So the DNS-only path is a dead end for the same underlying reason as Wix, even though Hostinger's panel is more capable at the apex.

---

## 3. Transfer-out path (and why it is unnecessary)

Not needed. §1 gives Cloudflare the zone while Hostinger keeps the registration. Transferring changes who bills renewals and who holds the EPP code; it unlocks no capability required for a Worker custom domain.

Documented path if it is ever wanted:

1. **Unlock.** **Domains → (domain) → Manage → Domain Overview → Transfer lock** → toggle off. Hostinger notes you should wait 12 hours before switching the lock back, and that an automatic re-lock may be the 60-day restriction.
2. **Get the code.** Same page, **Authorization code → Get code** (eye icon / "Get code" button). Treat it as a password.
3. **Start the transfer at the gaining registrar** and enter the code. Confirm the transfer email from Hostinger or the registry.
4. **TLD exceptions.** `.uk` uses an IPS tag change instead of EPP; `.ru` EPP codes are only issued via Hostinger support; `.es` needs identical contact details at both registrars and confirmation within 10 days.

Preconditions and timings, per Hostinger and Cloudflare:

- **60-day ICANN lock** since registration or the last transfer — Hostinger cannot override it. Also: the domain must not be suspended, expired, or in redemption.
- **DNSSEC must be disabled** before the transfer, same as before a nameserver change.
- **WHOIS privacy does not need to be turned off.**
- **Time:** Hostinger says transfers "typically take up to 7 days"; Cloudflare says up to 10 days total with about 30 minutes of actual work.
- **Cost:** Hostinger documents no release fee. The gaining registrar charges its transfer fee; Cloudflare Registrar is at-cost with no markup and most gTLD transfers include a one-year extension from the current expiry (ccTLDs like `.uk` may have no fee and no extension). Cloudflare additionally requires the domain to be **active on Cloudflare first** and to use Cloudflare for authoritative DNS — "You cannot use another DNS provider while registered with Cloudflare" — plus a verified account email and a payment method.
- **Mail breaks during the move** unless MX/SPF/DKIM/DMARC exist at the new DNS host (§5).

Since §1 is free and takes hours, not days, transferring is optional housekeeping.

---

## 4. What Cloudflare's docs actually require for a Worker custom domain

A **Custom Domain** is a route to a hostname "within a Cloudflare zone where the Worker is the origin". Prerequisites are a two-item list — "An active Cloudflare zone" and "A Worker to invoke" — with the caution: "You cannot create a Custom Domain on a hostname with an existing CNAME DNS record or on a zone you do not own."

Creating one is a no-DNS-work operation: Cloudflare "will create DNS records and issue necessary certificates on your behalf", and it will "generate an Advanced Certificate on your target zone for your target hostname" — no Advanced Certificate Manager subscription needed. Custom Domains match the hostname exactly, so the apex and `www` are two separate entries: "a Worker attached to `example.com` will not receive requests sent to `www.example.com`, and vice versa."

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

**Routes** are the alternative and have a stricter prerequisite: an active zone *and* a DNS record for the hostname already proxied by Cloudflare (orange cloud). Use Custom Domains when the Worker is the origin.

**Zone activation**, i.e. the nameserver step: add the domain at **Domains → Onboard a domain**, pick a plan (Free is fine), review the imported records, then set the two assigned nameservers at the registrar. Nameserver assignment is automatic and "cannot be changed". The zone reads **Pending Nameserver Update** until the parent delegates to those nameservers, and while pending it "is still not active and cannot be used to proxy traffic". Hostinger says allow up to 24 hours; Cloudflare says wait up to 24 hours for the registrar update. A Free-plan zone that stays pending for 28 days is auto-deleted, and a zone that loses its nameservers moves to **Moved** and is deleted 7 days later.

**Certificate timing:** Universal SSL arrives "within 15 minutes to 24 hours of domain activation" and covers the apex plus first-level subdomains. A Custom Domain's own certificate is issued asynchronously. Until then, HTTPS on the new hostname fails.

**Sequencing gotcha:** delete any `www` CNAME (the Hostinger-era one, or one created by the Cloudflare quick scan) *before* adding the Custom Domain. A pre-existing CNAME makes the attach fail, not silently overwrite.

---

## 5. Email: what must exist at Cloudflare before the switch

Hostinger's manual-setup article exists precisely for this situation — "Configure Hostinger Mail manually if it isn't connected via Hostinger nameservers" — and lists the full record set. Note also Hostinger's warning in the nameserver article: pointing a domain at *Hostinger* nameservers overwrites the zone with Hostinger Email records. The reverse is the risk here: moving away removes them all.

**Hostinger Mail** (the email included with hosting plans):

| Type | Host | Value |
|---|---|---|
| MX | `@` | `mx1.hostinger.com`, priority 5 |
| MX | `@` | `mx2.hostinger.com`, priority 10 |
| TXT | `@` | `v=spf1 include:_spf.mail.hostinger.com ~all` |
| CNAME | `hostingermail-a._domainkey` | `hostingermail-a.dkim.mail.hostinger.com` |
| CNAME | `hostingermail-b._domainkey` | `hostingermail-b.dkim.mail.hostinger.com` |
| CNAME | `hostingermail-c._domainkey` | `hostingermail-c.dkim.mail.hostinger.com` |
| TXT | `_dmarc` | `v=DMARC1; p=none; rua=mailto:dmarc@yourdomain.com` |

**Titan Email** (Hostinger's standalone/premium mail; Titan's own setup guide and Hostinger's Titan article agree):

| Type | Host | Value |
|---|---|---|
| MX | `@` | `mx1.titan.email`, priority 10 |
| MX | `@` | `mx2.titan.email`, priority 20 |
| TXT | `@` | `v=spf1 include:spf.titan.email ~all` |
| TXT | `_dmarc` | DMARC record from Hostinger's DMARC article |

Titan signs outgoing mail with a default DKIM signature; a custom DKIM record is optional and Titan-specific. Hostinger's Titan article adds a real post-move step: after the records propagate, go to **Emails → (domain) → Domain Verification** and click **Verify my domain**, otherwise the mailbox stays unverified.

**Autodiscover.** Neither Hostinger's manual Hostinger Mail guide nor Hostinger's or Titan's Titan setup guides list an `autodiscover` CNAME or `_autodiscover._tcp` SRV among the required records — they document MX, SPF, DKIM and DMARC, and clients are configured with explicit IMAP/SMTP settings. So there is nothing documented to recreate. Whether a specific Outlook build that previously relied on autodiscover behaves worse after the move is **UNVERIFIED**.

**What breaks if the records are missing.** Missing MX: inbound mail has nowhere to go — senders get a bounce or a temporary failure and mail queues or is lost. Missing SPF: receivers cannot authorise Hostinger/Titan to send for the domain, so outbound mail is more likely to be spam-filtered or rejected; Titan's own guide notes Gmail may reject mail from domains with unverified SPF. Missing DKIM CNAMEs: outbound mail is unsigned, which compounds the SPF problem. Missing DMARC: no policy and no aggregate reports — deliverability and spoofing protection degrade but mail still flows.

**The subscription is not cancelled — delivery is.** A Hostinger email plan is an account-level mailbox subscription; DNS is separate, which is exactly why Hostinger publishes a manual-setup path for domains whose DNS lives elsewhere. Changing nameservers therefore does not cancel Hostinger Email or Titan, and mailboxes, folders and billing stay intact; what breaks is delivery, immediately, until the records above exist in the Cloudflare zone. Hostinger does not state anywhere that a nameserver change cancels email — that negative is **UNVERIFIED**, but the supported external-DNS path is documented and is the stronger evidence.

**Recreate them before the switch, not after.** Cloudflare's quick scan is "not guaranteed to find all existing DNS records"; the onboarding page tells you to review records and explicitly warns that activating without correct records causes `NXDOMAIN` errors. Export the Hostinger zone first (**DNS / Nameservers** has Export/Import), then recreate every mail record in Cloudflare **DNS → Records**, and set MX/TXT/CNAME mail records to **DNS only** (grey cloud), as Cloudflare's example table shows.

---

## 6. Recommended path

Ordered, with the exact UI names:

1. **In hPanel — inventory the DNS.** **Domains → (domain) → DNS / Nameservers → DNS records**. Export the zone. Note every MX, SPF, DKIM, DMARC, verification TXT and any existing `www` record.
2. **In hPanel — clear the 2FA gate.** If **Domain Shield** is enabled on the domain, expect an approval prompt on the nameserver save.
3. **In hPanel — DNSSEC off, if present.** **DNS / Nameservers → DNSSEC** → delete the DS values; wait for removal to propagate.
4. **In Cloudflare — add the zone.** **Domains → Onboard a domain**, enter the apex, choose Free, let the scan run. Then **DNS → Records**: recreate the mail records from step 1, delete Hostinger parking/website records that no longer apply. Do this *now*, while Hostinger DNS is still authoritative, so the zone is correct the moment it activates.
5. **In Cloudflare — read the assigned nameservers** on the zone **Overview** page (also in the activation email). They cannot be chosen.
6. **In hPanel — change them.** **Domains → (domain) → DNS / Nameservers → Change Nameservers → Change nameservers**, enter both values, **Save**.
7. **Wait for Active.** Zone **Overview** flips from **Pending Nameserver Update** to **Active**, usually minutes to a few hours; Hostinger quotes up to 24 hours, Cloudflare up to 24 hours. Do not attach Custom Domains before this. Remember that during propagation hPanel may show the domain as temporarily unavailable.
8. **Deploy the Worker, then attach the hostnames.** `wrangler deploy` with the two `custom_domain: true` entries, or **Workers & Pages → Worker → Settings → Domains & Routes → Add → Custom Domain** for `example.com` and then `www.example.com`.
9. **Pick one canonical host and redirect the other.** Custom Domains are exact-match. For the redirecting hostname, add a proxied placeholder `A` record to `192.0.2.0` (or `AAAA` to `100::`) so the redirect rule has something to intercept.
10. **Verify.** `nslookup -type=ns example.com 1.1.1.1` shows the Cloudflare pair; `curl -I https://example.com` and `https://www.example.com` hit the Worker; the certificate is valid for both. Re-check mail with an inbound and an outbound test.

Gotchas worth knowing before starting:

- **Mail is the real risk, and it is a one-way door in the minutes after cutover.** Recreate MX/SPF/DKIM/DMARC at Cloudflare first; expect a short window of queued or bounced mail regardless of TTL.
- **A Hostinger Website Builder / AI Builder site on the domain dies.** It stops being served and Hostinger's SSL stops renewing. Reversible only by pointing nameservers back.
- **Domain Shield can stall the save.** It requires 2FA approval for nameserver changes.
- **Don't leave a `www` CNAME in place.** A Custom Domain refuses to attach to a hostname with an existing CNAME. Delete the Hostinger-era record (and any imported one) first.
- **Deleting a Custom Domain leaves its certificate behind.** Cloudflare does not delete the generated Advanced Certificate automatically; remove it under **SSL/TLS → Edge Certificates**.
- **Free-plan pending zones are deleted after 28 days.** Finish the nameserver change or re-add the zone (a re-added zone gets a *new* nameserver pair).
- **Propagation runs both ways.** Old NS can keep being served from resolver caches, so a stale Hostinger page during the window is normal, not a misconfiguration.

### Where Hostinger differs from the Wix note

- **No unassign step.** Wix requires the domain to be unassigned from its site before a nameserver change; Hostinger documents no such gate. The builder site simply stops working.
- **No explicit "keep it registered here" article.** Wix says outright you can keep the registration and change nameservers. Hostinger's equivalent is implicit: the nameserver article and the 21-platform pointing guide both assume the domain stays at Hostinger.
- **Apex aliasing exists.** Hostinger stores a `@` CNAME as `ALIAS` and flattens it; Wix has no documented apex alias, so the apex was impossible there for a second reason. Here the apex resolves fine and fails only at TLS.
- **DNSSEC is free and TLD-dependent**, managed as DS values in a DNSSEC tab, and Hostinger lets you add it while pointing at another provider (which is how you re-enable it for Cloudflare afterwards). Wix sells DNSSEC as a privacy add-on.
- **Transfer mechanics:** Hostinger needs an explicit **Transfer lock** toggle off plus **Authorization code → Get code**; `.uk` uses IPS tags, `.ru` needs support. Wix emails the code to the registrant contact.
- **The same conclusion holds:** nameservers, not a CNAME, and not a transfer.

---

## Sources

Hostinger support (all fetched 2026-12-06):

- How to change nameservers at Hostinger — https://www.hostinger.com/support/1696789-how-to-change-nameservers-at-hostinger/
- How to use the Domains section in Hostinger dashboard (DNS / Nameservers tabs, DNSSEC tab, Domain Shield 2FA, EPP code) — https://www.hostinger.com/support/6940479-how-to-use-the-domains-section-in-hostinger-dashboard/
- How to point a domain to external services at Hostinger (nameservers vs A vs CNAME) — https://www.hostinger.com/support/4737652-how-to-point-a-domain-to-external-services-at-hostinger/
- How to point a domain to Hostinger (preconditions, email-record overwrite warning) — https://www.hostinger.com/support/1863967-how-to-point-a-domain-to-hostinger/
- How to manage CNAME records at Hostinger (use ALIAS for `@`, CDN note) — https://www.hostinger.com/support/4738777-how-to-manage-cname-records-at-hostinger/
- CNAME vs ALIAS records at Hostinger (`@` CNAME saved as ALIAS, resolves to IP) — https://www.hostinger.com/support/10085192-cname-vs-alias-records-at-hostinger/
- How to use DNSSEC records at Hostinger (DS values, provider-generated, Cloudflare example) — https://www.hostinger.com/support/3667267-how-to-use-dnssec-records-at-hostinger/
- Set up a domain for Hostinger Mail manually (MX, SPF, DKIM, DMARC) — https://www.hostinger.com/support/8671319-set-up-a-domain-for-hostinger-email-manually/
- Hostinger Email MX Records — https://www.hostinger.com/support/4407237-hostinger-email-mx-records/
- How to manage MX records at Hostinger — https://www.hostinger.com/support/4443666-how-to-manage-mx-records-at-hostinger/
- How to set up a domain for Titan Email at Hostinger — https://www.hostinger.com/support/3559975-how-to-set-up-a-domain-for-titan-email-at-hostinger/
- Changing DNS records at other domain registrars for Hostinger (email records to recreate, Cloudflare listed) — https://www.hostinger.com/support/4410887-how-to-change-dns-records-in-other-domain-registrars-at-hostinger/
- How to transfer your domain out of Hostinger (unlock, EPP, 60 days, DNSSEC, `.uk`/`.ru`/`.es`) — https://www.hostinger.com/support/how-to-transfer-your-domain-out-of-hostinger/
- Premium DNS: what it is and when you need it — https://www.hostinger.com/tutorials/premium-dns
- (Titan's own setup guide, used for the Titan record set and the DKIM/SPF behaviour) — https://support.titan.email/hc/en-us/articles/360036853934-Setup-Titan-for-your-domain

Cloudflare docs (all fetched 2026-12-06):

- Custom Domains — https://developers.cloudflare.com/workers/configuration/routing/custom-domains/
- workers.dev (Free website, not for production) — https://developers.cloudflare.com/workers/configuration/routing/workers-dev/
- Set up a primary zone (Full setup, incl. "turn off DNSSEC") — https://developers.cloudflare.com/dns/zone-setups/full-setup/setup/
- Zone status (Pending, 28-day deletion, Moved, Purged) — https://developers.cloudflare.com/dns/zone-setups/reference/domain-status/
- CNAME flattening — https://developers.cloudflare.com/dns/cname-flattening/
- Error 1014: CNAME Cross-User Banned — https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-1xxx-errors/error-1014/
- Transfer your domain to Cloudflare (cost, timings, active-zone requirement) — https://developers.cloudflare.com/registrar/get-started/transfer-domain-to-cloudflare/
- React Router on Workers (framework guide) — https://developers.cloudflare.com/workers/framework-guides/web-apps/react-router/

Standards:

- RFC 1034 §3.6.2 — https://www.rfc-editor.org/rfc/rfc1034.txt
- RFC 1912 §2.4 — https://www.rfc-editor.org/rfc/rfc1912.txt

Direct observation (2026-12-06, read-only TLS probes against a live Worker host, no writes):

- Correct SNI → certificate SAN `DNS:ace.seifsheikhelarab.workers.dev, DNS:*.ace.seifsheikhelarab.workers.dev`.
- Unrelated SNI with no Cloudflare zone (`qqq-nonexistent-9f3a2b.invalid`) → `SSL alert number 40`, handshake failure, no peer certificate.
- SNI `example.com` (a real Cloudflare zone: NS `hera.ns.cloudflare.com`, `elliott.ns.cloudflare.com`) → Cloudflare presents a valid `example.com` certificate from the Worker's IP. Confirms certificate selection follows the SNI's zone, not the destination IP.
