// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
"use strict";

var EXPORTED_SYMBOLS = ["HostnameScopes"];

const { classes: Cc, interfaces: Ci } = Components;
const ENTITY_SUFFIX = ".*";

function suffixes(host) {
  const result = [];
  for (let offset = 0; offset < host.length;) {
    result.push(host.slice(offset));
    const dot = host.indexOf(".", offset);
    if (dot < 0) {
      break;
    }
    offset = dot + 1;
  }
  return result;
}

function scopeKeys(host, hasEntityScopes) {
  const keys = suffixes(host);
  if (!hasEntityScopes) {
    return keys;
  }
  try {
    const service = Cc["@mozilla.org/network/effective-tld-service;1"]
      .getService(Ci.nsIEffectiveTLDService);
    const base = service.getBaseDomainFromHost(host);
    const publicSuffix = base.indexOf(".");
    if (publicSuffix > 0 && (host === base || host.endsWith("." + base))) {
      const prefix = host.slice(0, host.length - (base.length - publicSuffix));
      for (const name of suffixes(prefix)) {
        keys.push(name + ENTITY_SUFFIX);
      }
    }
  } catch (error) {
    // IP addresses and single-label hosts have no registrable domain.
  }
  return keys;
}

var HostnameScopes = Object.freeze({ keys: scopeKeys, entitySuffix: ENTITY_SUFFIX });
