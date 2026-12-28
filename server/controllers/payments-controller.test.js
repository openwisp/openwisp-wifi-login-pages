// Verify that payment status requests preserve valid authentication.
import axios from "axios";
import cookie from "cookie-signature";
import payments from "./payments-controller";
import Logger from "../utils/logger";

jest.mock("axios");
jest.mock("../utils/logger", () => ({
  __esModule: true,
  default: {warn: jest.fn()},
  logResponseError: jest.fn(),
}));
jest.mock("../config.json", () => [
  {
    slug: "default",
    host: "https://radius.test",
    timeout: 10,
    secret_key: "test-secret",
  },
]);

const createResponse = () => {
  const res = {};
  res.status = jest.fn(() => res);
  res.type = jest.fn(() => res);
  res.send = jest.fn(() => res);
  return res;
};

describe("payments-controller", () => {
  afterEach(() => {
    jest.resetAllMocks();
  });

  it("forwards the verified token from the organization's signed cookie", () => {
    const signedToken = cookie.sign("test-token", "test-secret");
    axios.mockResolvedValue({status: 200, data: {status: "success"}});
    const req = {
      params: {organization: "default", paymentId: "payment-id"},
      headers: {authorization: `Bearer ${signedToken}`},
      cookies: {default_auth_token: signedToken},
    };
    const res = createResponse();
    payments(req, res);
    expect(axios).toHaveBeenCalledWith(
      expect.objectContaining({
        headers: expect.objectContaining({Authorization: "Bearer test-token"}),
      }),
    );
  });

  it("does not forward a matching cookie with an invalid signature", () => {
    const signedToken = cookie.sign("test-token", "wrong-secret");
    const req = {
      params: {organization: "default", paymentId: "payment-id"},
      headers: {authorization: `Bearer ${signedToken}`},
      cookies: {default_auth_token: signedToken},
    };
    const res = createResponse();
    payments(req, res);
    expect(axios).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(401);
    expect(Logger.warn).toHaveBeenCalledWith(
      "Rejected invalid payment authentication cookie",
    );
  });

  it("continues forwarding a regular bearer token", () => {
    axios.mockResolvedValue({status: 200, data: {status: "success"}});
    const req = {
      params: {organization: "default", paymentId: "payment-id"},
      headers: {authorization: "Bearer test-token"},
      cookies: {
        default_auth_token: cookie.sign("test-token", "test-secret"),
      },
    };
    const res = createResponse();
    payments(req, res);
    expect(axios).toHaveBeenCalledWith(
      expect.objectContaining({
        headers: expect.objectContaining({Authorization: "Bearer test-token"}),
      }),
    );
  });
});
