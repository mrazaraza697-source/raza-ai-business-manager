import deviceControl from "../lib/handlers/device-control.js";

// Companion-only public actions authenticate with a single-use pairing code
// or a stored device token inside the handler itself. Owner dashboard actions
// remain on the authenticated shared router.
export default async function handler(req, res) {
  const action = Array.isArray(req.query?.action) ? req.query.action[0] : req.query?.action;
  if (!["pair-exchange", "heartbeat"].includes(String(action || ""))) {
    return res.status(404).json({ error: "Device API route not found." });
  }
  return deviceControl(req, res);
}
