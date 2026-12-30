import {t} from "ttag";

const getRetryGuidance = (retryAt) => {
  if (retryAt !== null && retryAt !== undefined && retryAt !== "") {
    const retryDate = new Date(retryAt);
    if (!Number.isNaN(retryDate.getTime())) {
      const localRetryTime = new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(retryDate);
      return t`You can try again after ${localRetryTime}.`;
    }
  }
  return t`Please try again later. If you still cannot recover your purchase, contact support.`;
};

const getErrorText = (error, fallbackVal = "") => {
  const data = (error.response && error.response.data) || {};
  if (data.code === "payment_blocked") {
    // Backend details may disclose where the restriction applies.
    return t`Payments are temporarily unavailable. Please try again later.`;
  }
  // eslint-disable-next-line no-nested-ternary
  const message = data.detail
    ? data.detail
    : data.non_field_errors
      ? data.non_field_errors[0]
      : fallbackVal;
  if (!Object.prototype.hasOwnProperty.call(data, "retry_at")) {
    return message;
  }
  return [message, getRetryGuidance(data.retry_at)].filter(Boolean).join(" ");
};
export default getErrorText;
