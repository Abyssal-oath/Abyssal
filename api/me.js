"use strict";
module.exports = function me(req, res) {
  return require("../_lib/runtime.js")().api.me(req, res);
};
