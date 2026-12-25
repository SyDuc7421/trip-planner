// Vercel Function: POST /api/feedback. Needs a private Blob store connected to the project; the SDK finds its credentials by itself.

import { put } from "@vercel/blob";
import { receive } from "./_receive.js";

export const POST = (request) => receive(request, (path, text) => put(path, text, { access: "private", addRandomSuffix: true, contentType: "application/json; charset=utf-8" }));
