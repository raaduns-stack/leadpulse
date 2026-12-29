# Source Connector Destination Policy

## Default policy

Source connector destinations are resolved server-side for every connection attempt. Public addresses are permitted by default. Loopback, private, link-local, shared-address, documentation, benchmarking, multicast, reserved, and special-purpose IPv4/IPv6 ranges are denied unless explicitly allowlisted.

The policy is enforced in both the admin connection test and the source indexing worker. Both connect to the resolved IP address, not the original hostname, so a later DNS response cannot change the destination of that connection. When TLS is enabled, certificate verification remains enabled and the original hostname is supplied as TLS SNI/servername.

## Private destination allowlist

Configure the application process environment variable:

`SOURCE_CONNECTOR_PRIVATE_ALLOWLIST`

Value: comma-separated exact hostnames and/or IP addresses, for example:

```text
SOURCE_CONNECTOR_PRIVATE_ALLOWLIST=trustedg.internal.example,10.20.30.40,2001:db8:abcd::10
```

This is server-side configuration only. It is not accepted from the browser, saved in the application database, or exposed by the settings API. Hostname entries are exact matches; wildcard and suffix matching are not supported. IP entries authorize only that exact IP.

A hostname entry authorizes its DNS-resolved addresses for the connection attempt. DNS is resolved afresh for each attempt and the chosen IP is pinned for that connection. All returned addresses are checked; if any address is restricted and the hostname or that exact IP is not allowlisted, the attempt fails closed.

Restart/reload the application process after changing the environment variable. Do not add broad private network ranges or shared production subnets. Prefer exact service hostnames or individual addresses.

## Operational boundary

This policy does not authorize a live source connection or production indexing. The source account must remain SELECT-only, and live activation still requires the applicable Gate 2 and Gate 1 approvals. Network-level egress controls should additionally restrict application workers to approved source destinations where infrastructure permits.
