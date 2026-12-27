const dns = require("node:dns");

const originalLookup = dns.lookup;

dns.lookup = function (hostname, options, callback) {
  if (typeof options === "function") {
    callback = options;
    options = {};
  }

  if (typeof options === "number") {
    options = { hints: options };
  }

  return originalLookup.call(
    this,
    hostname,
    { ...options, family: 4 },
    callback
  );
};
