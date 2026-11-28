import { afterEach, vi } from "vitest";
import { cleanup } from "@testing-library/react";
import { resetGatewayCircuit } from "@/lib/api/gateway-circuit";
afterEach(() => { cleanup(); vi.restoreAllMocks(); resetGatewayCircuit(); });
if (typeof HTMLDialogElement !== "undefined") {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
}
