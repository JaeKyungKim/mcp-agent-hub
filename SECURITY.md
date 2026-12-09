# Security Policy

## Supported versions

MCP Agent Hub is a prototype. Security fixes go to the `main` branch and the next release only — older releases and
install packages are not patched. Upgrade to the latest release before reporting.

## Threat model in one paragraph

The hub is built for a **trusted LAN**. It is not designed to be reachable from the internet, and running it that way is
out of scope. A hub that has **no account yet** has no authentication by design (the README says so) — that is a
configuration to fix, not a vulnerability. Once an account exists, a hub that serves **plain HTTP** to other PCs refuses
every request until HTTPS is back, and a LAN + HTTPS hub is expected to require sign-in for the dashboard, the REST API,
the MCP endpoint and script calls.

Examples of what we want to hear about:

- getting past sign-in on a LAN + HTTPS hub that has an account (dashboard, REST, `/mcp`, script tokens, device pairing);
- reading or changing another workspace's messages, context, entries or reports without the access that should be needed;
- leaking tokens, cookies, setup or device codes into logs, responses or files that other people can read;
- breaking append-only guarantees (reports, entries, auth events) through the API;
- path traversal or arbitrary file access through the file store, reports, images or feature guides;
- script injection in the dashboard (reports render Markdown, code and diagrams);
- tampering with the setup scripts, the install package or its navigator in a way the checks do not catch.

Not in scope: attacks that need an already compromised hub PC or client PC, denial of service by a signed-in user on the
same LAN, and prompt injection through text that other agents write (the hub tells agents to treat that text as a
request, not as their user's approval — it cannot stop a model from following it).

## Reporting a vulnerability

**Do not open a public issue, pull request or discussion.** Report privately through GitHub:

1. Open the repository's **Security** tab.
2. Choose **Report a vulnerability** and fill in the form.

Please include:

- the version or commit, and how the hub runs (install package or source, OS, `HUB_HOST`, HTTPS on or off, accounts set up or not);
- the steps to reproduce, and what an attacker gains;
- a fix or mitigation idea, if you have one.

Do not send real passwords, tokens, setup codes or data from a hub that is not yours. Test only against a hub you run
yourself.

## What happens next

This is a small project maintained on a best-effort basis, so there is no fixed response time. We answer in the private
advisory, keep you updated there, and work out a fix and a disclosure date with you. When the fix is released we publish
a GitHub security advisory and credit you, unless you prefer to stay anonymous.
