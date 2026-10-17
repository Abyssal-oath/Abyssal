"use strict";
module.exports = function logout(req, res) {
  return require("../../_lib/runtime.js")().api.logout(req, res);
};
