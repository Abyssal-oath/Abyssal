"use strict";
module.exports = function authCallback(req, res) {
  return require("../../_lib/runtime.js")().api.authCallback(req, res);
};
