"use strict";
module.exports = function authStart(req, res) {
  return require("../../_lib/runtime.js")().api.authStart(req, res);
};
