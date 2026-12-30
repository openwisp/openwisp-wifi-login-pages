import axios from "axios";
import {t} from "ttag";
import {toast} from "react-toastify";
import {paymentStatusUrl} from "../constants";
import logError from "./log-error";

export const getPaymentStatus = async (
  orgSlug,
  paymentId,
  tokenInfo,
  isCurrent = () => true,
) => {
  const url = paymentStatusUrl(orgSlug, paymentId);
  const {tokenType, tokenValue} = tokenInfo;
  try {
    const response = await axios({
      method: "post",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        Authorization: `${tokenType} ${tokenValue}`,
      },
      url,
    });
    if (response.status === 200) {
      if (
        isCurrent() &&
        response.data.message &&
        response.data.status !== "processing"
      ) {
        if (response.data.status === "failed") {
          toast.error(response.data.message);
        } else {
          toast.info(response.data.message);
        }
      }
      return response.data;
    }
    logError(response, "get-payment-status returned a non 200 response status");
    return false;
  } catch (error) {
    if (isCurrent()) {
      logError(error, "get-payment-status returned a non 200 response status");
    }
    // Callers need to distinguish expired credentials from an unavailable
    // status so they can send the user through sign-in recovery.
    if (
      error.response?.status === 401 ||
      error.response?.data?.code === "payment_abuse_deactivated"
    ) {
      throw error;
    }
    return false;
  }
};

const getPaymentStatusRedirectUrl = async (
  orgSlug,
  paymentId,
  tokenInfo,
  setUserData,
  userData,
  isCurrent = () => true,
  getCurrentUserData = () => userData,
) => {
  const payment = await getPaymentStatus(
    orgSlug,
    paymentId,
    tokenInfo,
    isCurrent,
  );
  if (!isCurrent()) {
    return null;
  }
  const verifiedPayment = payment
    ? {...payment, payment_id: payment.payment_id || paymentId}
    : payment;
  // A verified lookup can finish after the same buyer's token or user data changes.
  const currentUserData = getCurrentUserData() || userData;
  const {status: paymentStatus, reason} = verifiedPayment || {};
  switch (paymentStatus) {
    case "waiting":
    case "processing":
      return `/${orgSlug}/payment/processing`;
    case "success":
      if (setUserData && userData) {
        setUserData({
          ...currentUserData,
          payment_outcome: verifiedPayment,
          payment_url: null,
          // For refreshing of radius_user_token which is required
          // when the user is upgrading from the status modal after
          // exhausting limits on their current plan.
          radius_user_token: undefined,
        });
      }
      return `/${orgSlug}/payment/${paymentStatus}`;
    case "failed":
      // Older servers do not return an order ID, but the authenticated
      // status response is still evidence of the payment's outcome.
      setUserData({
        ...currentUserData,
        payment_url: null,
        payment_outcome: verifiedPayment,
      });
      return `/${orgSlug}/payment/${reason === "cancelled" ? "cancelled" : "failed"}`;
    default:
      toast.error(t`ERR_OCCUR`);
      return `/${orgSlug}/payment/processing`;
  }
};

export default getPaymentStatusRedirectUrl;
