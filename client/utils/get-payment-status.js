import axios from "axios";
import {t} from "ttag";
import {toast} from "react-toastify";
import {paymentStatusUrl} from "../constants";
import logError from "./log-error";
import {confirmPaymentReturn} from "./payment";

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
    logError(error, "get-payment-status returned a non 200 response status");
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
  const {status: paymentStatus, reason} = payment || {};
  switch (paymentStatus) {
    case "waiting":
      return `/${orgSlug}/payment/draft`;
    case "processing":
      return `/${orgSlug}/payment/processing`;
    case "success":
      // The return page can skip its status request only after fulfillment.
      confirmPaymentReturn(orgSlug, paymentId);
      if (setUserData && userData) {
        setUserData({
          ...userData,
          is_verified: true,
          payment_url: null,
          // For refreshing of radius_user_token which is required
          // when the user is upgrading from the status modal after
          // exhausting limits on their current plan.
          radius_user_token: undefined,
        });
      }
      return `/${orgSlug}/payment/${paymentStatus}`;
    case "failed":
      if (reason === "cancelled") {
        return `/${orgSlug}/payment/cancelled`;
      }
      setUserData({...userData, payment_url: null});
      return `/${orgSlug}/payment/${paymentStatus}`;
    default:
      // Request failed
      toast.error(t`ERR_OCCUR`);
      setUserData({...userData, payment_url: null});
      return `/${orgSlug}/payment/failed`;
  }
};

export default getPaymentStatusRedirectUrl;
