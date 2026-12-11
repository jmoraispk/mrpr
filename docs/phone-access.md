# Using Mr. PR from your phone

Mr. PR is static files and your browser, so the phone needs nothing installed
and nothing served. Open the site, sign in, review. What the phone does need is
the same thing your laptop's browser needs: a route to your GitLab server.

- **GitLab on the public internet** (gitlab.com and the like): nothing to do.
  Open the site on the phone and sign in.
- **GitLab behind a company VPN**: the phone has to reach it some other way.
  If a computer of yours is already on the VPN, [Tailscale](https://tailscale.com)
  can lend the phone that computer's route. The rest of this page is that setup.

Before you start, check that routing company traffic to a personal device is
allowed where you work. It is a policy question, not a technical one, and the
answer may be no.

## What you need

- Tailscale on the computer that has the VPN, and on the phone, signed in to the
  same tailnet.
- That computer awake while you review. The phone's route to GitLab runs
  through it.
- The site's usual address. You do not need to serve Mr. PR yourself: the
  hosted site is already on HTTPS and already registered as a sign-in
  redirect, and serving it locally changes nothing about reaching GitLab.

## Two ways to give the phone a route

| | Exit node | Subnet routes |
| --- | --- | --- |
| On the computer | `tailscale up --advertise-exit-node` | `tailscale up --advertise-routes=<CIDRs>` |
| In the admin console | Approve the exit node | Approve the routes, then add split DNS for your company domain |
| On the phone | Pick the computer as exit node | Turn on *Use Tailscale subnets* |
| DNS | Follows the exit node, nothing to set up | Set up by hand; failures look like routing failures |
| What goes through the computer | **All** the phone's traffic | Only GitLab and company DNS |
| Rest of the phone's browsing | Slower: it goes through the computer and the company network | Unaffected |
| If the computer sleeps | The phone loses all internet until you switch off the exit node | Only Mr. PR stops working |
| Policy footprint | Larger: your personal browsing leaves through the company network | Scoped to GitLab and DNS |

Start with the exit node: it takes DNS out of the picture, so it is the quickest
way to prove the whole chain works. If you keep using this, move to subnet
routes, so your personal traffic is not routed through your employer.

The computer's side is set up once. After that, everything happens on the phone.

| Step | Where | How often |
| --- | --- | --- |
| Advertise | Computer's terminal | Once; it survives reboots |
| Approve | Tailscale admin console, from any browser, the phone's included | Once |
| Select and deselect | Phone's Tailscale app | Each time you want it |

## Exit node, step by step

Each step has a check. Do not move on until it passes: every later step depends
on the earlier ones, and the failures all look alike from the phone.

1. **Note the computer's public IP.** On the computer, open
   <https://api.ipify.org>. You will compare against it in step 4.

2. **Advertise the exit node.** On the computer:

   ```bash
   tailscale up --advertise-exit-node
   ```

   If it warns that it would reset other settings, it prints the flags to add;
   run what it prints.

3. **Approve it.** Admin console → Machines → your computer → Edit route
   settings → *Use as exit node*. Check: the machine shows an *Exit Node* badge,
   not a pending one.

4. **Select it on the phone.** Open Tailscale, sign in, Exit Node → your
   computer. Check: on the phone, <https://api.ipify.org> shows the same IP as
   step 1. If it shows your carrier's, the exit node is not in use, and nothing
   below will work.

5. **Reach GitLab.** On the phone, open your GitLab server's address. Check:
   GitLab's sign-in page loads. If it times out while step 4 passed, the
   computer's VPN client is refusing to forward traffic from other devices. Many
   company VPN clients do, and no Tailscale setting changes it.

6. **Sign in to Mr. PR.** Open the site on the phone and sign in. GitLab sends
   you back to the site's `/app/`, as it does on your computer.

## Subnet routes, instead

Find what to route on the computer while it is on the VPN:

- GitLab's addresses: `nslookup <your-gitlab-host>`.
- Company DNS servers: `ipconfig /all` on Windows, `scutil --dns` on macOS,
  `resolvectl status` on Linux.

Advertise those, narrowly, as `/24`s or `/32`s rather than a whole `/8`:

```bash
tailscale up --advertise-routes=<gitlab-range>,<dns-range>
```

Then, in the admin console, approve the routes, and under DNS → Nameservers add
each company DNS server as a custom nameserver restricted to your company's
domain. Without that, the route works but the phone cannot resolve GitLab's
name. On the phone, turn on *Use Tailscale subnets*, then follow steps 5 and 6
above.

Every device on your tailnet can reach whatever you advertise, not only the
phone. Advertise as little as works.

## When you are done

Switch off the exit node on the phone (Exit Node → None), or turn Tailscale off
entirely. Do it before the computer goes to sleep. The selection is sticky, and
Tailscale fails closed: with the exit node gone, the phone's traffic is dropped
rather than sent the usual way, so the phone looks as if it has no internet at
all.

## Serving Mr. PR yourself over Tailscale

You do not need to for any of the above. If you do want to, for example to try
a local build on the phone:

- **Use HTTPS, not the tailnet IP.** Sign-in uses `crypto.subtle` for PKCE,
  which browsers only provide on secure origins. `http://100.x.y.z:4173` loads
  the page and then cannot sign in. `tailscale serve` gives the computer an HTTPS
  address under `ts.net` with a real certificate:

  ```bash
  npm run build:site --prefix web
  ```

  ```bash
  npm run preview:site --prefix web -- --host 127.0.0.1 --port 4173 --strictPort
  ```

  ```bash
  tailscale serve --bg --https=443 http://127.0.0.1:4173
  ```

  `tailscale serve status` shows the address; `tailscale serve reset` takes it
  down. If the phone shows *Blocked request*, add that address to
  `preview.allowedHosts` in `web/vite.site.config.ts`.

- **Register the new origin.** The sign-in redirect is the origin plus `/app/`,
  matched exactly, so add `https://<machine>.<tailnet>.ts.net/app/` to the
  GitLab application's redirect URIs.

- **It is a separate sign-in.** Tokens live in the origin's `localStorage`, so a
  sign-in on the `ts.net` address does not carry over from the hosted site, or
  back.
