/* eslint-disable react/require-default-props */
import {Cookies} from "react-cookie";
import PropTypes from "prop-types";
import React from "react";
import {Navigate} from "react-router-dom";
import {toast} from "react-toastify";
import {t} from "ttag";
import LoadingContext from "../../utils/loading-context";
import Loader from "../../utils/loader";
import validateToken, {
  handlePaymentAbuseDeactivated,
  handlePaymentStatusUnauthorized,
} from "../../utils/validate-token";
import getPaymentStatusRedirectUrl from "../../utils/get-payment-status";
import {sessionStorage} from "../../utils/storage";
import {
  gatewayRoute,
  getPaymentLoginUrl,
  getPaymentRoute,
  hasPendingPayment,
  readPaymentReturnContext,
  storePaymentReturnContext,
  usesPaymentIframe,
} from "../../utils/payment";

export default class PaymentProcess extends React.Component {
  constructor(props) {
    super(props);
    this.iframeRef = React.createRef();
    this.isComponentMounted = true;
    this.state = {
      isTokenValid: null,
      iframeHeight: 450,
    };
  }

  async componentDidMount() {
    const {cookies, orgSlug, setUserData, logout, settings} = this.props;
    let {userData} = this.props;
    const initialUserData = userData;
    let validatedUserData;
    const {setLoading} = this.context;

    setLoading(true, this);
    toast.info(t`PLEASE_WAIT`, {autoClose: 10000});
    const isTokenValid = await validateToken(
      cookies,
      orgSlug,
      (data) => {
        // Connected props may not yet reflect the validation update.
        validatedUserData = data;
        setUserData(data);
      },
      userData,
      logout,
    );

    if (!this.isComponentMounted) {
      return;
    }
    if (isTokenValid === false) {
      setLoading(false, this);
      return;
    }
    ({userData} = this.props);
    userData = validatedUserData || userData;
    const initialPayment = hasPendingPayment(initialUserData);
    // A completed-payment refresh can clear fields needed to restore portal
    // access, so retain the pending payment's original context in that case.
    const preserveInitialContext =
      initialPayment &&
      (!hasPendingPayment(userData) ||
        (initialUserData.in_upgrade && !userData.in_upgrade) ||
        (typeof initialUserData.payment_requires_internet === "boolean" &&
          userData.payment_requires_internet === undefined));
    const paymentData = preserveInitialContext ? initialUserData : userData;
    if (hasPendingPayment(paymentData)) {
      storePaymentReturnContext(
        paymentData,
        settings,
        orgSlug,
        cookies.get(`${orgSlug}_macaddr`),
      );
    }
    setUserData({...userData});
    this.setState({isTokenValid});
    window.addEventListener("message", this.handlePostMessage);
  }

  componentWillUnmount() {
    this.isComponentMounted = false;
    const {setLoading} = this.context;
    setLoading(false, this);
    window.removeEventListener("message", this.handlePostMessage);
  }

  handlePostMessage = async (event) => {
    const {userData, orgSlug, setUserData, navigate, cookies, logout, settings} =
      this.props;
    const {setLoading} = this.context;
    const {message, type} = event.data;
    // For security reasons, read https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage#security_concern
    if (
      (userData.payment_url &&
        event.origin === new URL(userData.payment_url).origin) ||
      event.origin === window.location.origin
    ) {
      switch (type) {
        case "paymentClose": {
          const returnContext = readPaymentReturnContext(orgSlug);
          const paymentToken =
            sessionStorage.getItem(`${orgSlug}_auth_token`) ||
            userData.auth_token ||
            userData.key ||
            cookies.get(`${orgSlug}_auth_token`);
          this.checkingPayment = true;
          let redirectUrl;
          try {
            // Get payment status from the backend
            redirectUrl = await getPaymentStatusRedirectUrl(
              orgSlug,
              message.paymentId,
              {
                tokenType: "Bearer",
                tokenValue: paymentToken,
              },
              setUserData,
              userData,
            );
          } catch (error) {
            this.checkingPayment = false;
            if (!this.isComponentMounted) {
              return;
            }
            if (error.response?.data?.code === "payment_abuse_deactivated") {
              handlePaymentAbuseDeactivated(
                error.response.data,
                cookies,
                orgSlug,
                logout,
                setUserData,
              );
              setLoading(false, this);
              navigate(getPaymentLoginUrl(orgSlug, "processing"));
              return;
            }
            if (error.response?.status === 401) {
              handlePaymentStatusUnauthorized(
                cookies,
                orgSlug,
                logout,
                setUserData,
              );
              setLoading(false, this);
              navigate(getPaymentLoginUrl(orgSlug, "processing"));
              return;
            }
            throw error;
          }
          if (!this.isComponentMounted || !redirectUrl) {
            this.checkingPayment = false;
            return;
          }
          if (
            redirectUrl === `/${orgSlug}/payment/success` ||
            redirectUrl === `/${orgSlug}/payment/processing`
          ) {
            storePaymentReturnContext(
              {
                ...userData,
                username: returnContext?.username || userData.username,
                order_id: returnContext?.orderId || userData.order_id,
                payment_id: message.paymentId,
                ...(returnContext && {
                  in_upgrade: returnContext.inUpgrade,
                  payment_requires_internet:
                    returnContext.paymentRequiresInternet,
                }),
              },
              settings,
              orgSlug,
              returnContext?.deviceMac || cookies.get(`${orgSlug}_macaddr`),
            );
          }
          navigate(redirectUrl);
          break;
        }
        case "showLoader":
          setLoading(true, this);
          break;
        case "setHeight":
          this.setState({iframeHeight: message});
          setLoading(false, this);
          toast.dismiss();
          break;
        default:
        // no op
      }
    }
  };

  // eslint-disable-next-line class-methods-use-this
  redirectToPaymentUrl(paymentUrl) {
    window.location.assign(paymentUrl);
  }

  render() {
    const {orgSlug, isAuthenticated, userData, settings} = this.props;
    const redirectToStatus = () => <Navigate to={`/${orgSlug}/status`} />;
    const {isTokenValid, iframeHeight} = this.state;

    // not registered with bank card flow
    if (isTokenValid && !userData.payment_url && !this.checkingPayment) {
      return redirectToStatus();
    }

    // likely somebody opening this page by mistake
    if (isAuthenticated === false) {
      return redirectToStatus();
    }

    if (userData.payment_blocked || userData.remaining_payment_attempts === 0) {
      return redirectToStatus();
    }

    // checked before token validation to never load an unselected payment
    if (
      getPaymentRoute(orgSlug, userData, settings) === gatewayRoute(orgSlug)
    ) {
      return <Navigate to={gatewayRoute(orgSlug)} />;
    }

    // The return context must be saved before either payment presentation starts.
    if (isTokenValid !== true) {
      return <Loader />;
    }

    if (
      isTokenValid === true &&
      usesPaymentIframe(userData, settings) === false
    ) {
      this.redirectToPaymentUrl(userData.payment_url);
      return null;
    }

    return (
      <div className="container content">
        <div className="inner payment-process">
          <div className="main-column single">
            <iframe
              ref={this.iframeRef}
              src={userData.payment_url}
              name="owisp-payment-iframe"
              title="owisp-payment-iframe"
              height={iframeHeight}
            />
          </div>
        </div>
      </div>
    );
  }
}
PaymentProcess.contextType = LoadingContext;
PaymentProcess.propTypes = {
  orgSlug: PropTypes.string,
  userData: PropTypes.object.isRequired,
  setUserData: PropTypes.func.isRequired,
  isAuthenticated: PropTypes.bool,
  logout: PropTypes.func.isRequired,
  cookies: PropTypes.instanceOf(Cookies).isRequired,
  settings: PropTypes.shape({
    payment_iframe: PropTypes.bool,
  }).isRequired,
  navigate: PropTypes.func.isRequired,
};
