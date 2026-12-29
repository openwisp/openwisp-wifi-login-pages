/* eslint-disable react/require-default-props */
import {Cookies} from "react-cookie";
import PropTypes from "prop-types";
import React from "react";
import {Navigate} from "react-router-dom";
import {toast} from "react-toastify";
import {t} from "ttag";
import LoadingContext from "../../utils/loading-context";
import Loader from "../../utils/loader";
import validateToken from "../../utils/validate-token";
import getPaymentStatusRedirectUrl from "../../utils/get-payment-status";
import {sessionStorage} from "../../utils/storage";
import {
  gatewayRoute,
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
    this.checkingPayment = false;
    this.state = {
      isTokenValid: null,
      iframeHeight: 450,
    };
  }

  async componentDidMount() {
    const {cookies, orgSlug, setUserData, logout, settings} = this.props;
    const deviceMac = cookies.get(`${orgSlug}_macaddr`);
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
    // Token validation can clear the payment ID or upgrade fields once the
    // order completes. Keep the original details so the return page can verify
    // the payment and decide whether the buyer already has a portal session.
    const preserveInitialContext =
      initialPayment &&
      (!hasPendingPayment(userData) ||
        (initialUserData.payment_id && !userData.payment_id) ||
        (initialUserData.in_upgrade && !userData.in_upgrade) ||
        (typeof initialUserData.payment_requires_internet === "boolean" &&
          userData.payment_requires_internet === undefined));
    const paymentData = preserveInitialContext ? initialUserData : userData;
    if (hasPendingPayment(paymentData)) {
      // A hosted checkout leaves the app, so the return page cannot rely on Redux.
      storePaymentReturnContext(paymentData, settings, orgSlug, deviceMac);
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
    const {userData, orgSlug, setUserData, navigate, settings, cookies} =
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
          // Duplicate close messages can start concurrent status checks and
          // schedule the same reconnect more than once before navigation.
          if (this.checkingPayment) {
            return;
          }
          const context = readPaymentReturnContext(orgSlug);
          // Late messages from an earlier iframe must not replace this order.
          if (
            (context &&
              context.paymentId &&
              context.paymentId !== message.paymentId) ||
            (userData.payment_id && userData.payment_id !== message.paymentId)
          ) {
            return;
          }
          this.checkingPayment = true;
          // A delayed response must not update a newer checkout or an unmounted page.
          const isCurrentPayment = () => {
            const currentContext = readPaymentReturnContext(orgSlug);
            const {userData: currentUser, orgSlug: currentOrg} = this.props;
            return (
              this.isComponentMounted &&
              currentOrg === orgSlug &&
              (!currentContext?.paymentId ||
                currentContext.paymentId === message.paymentId) &&
              (!currentUser.payment_id ||
                currentUser.payment_id === message.paymentId)
            );
          };
          // The iframe signals that checkout closed. Only the backend can confirm payment.
          const redirectUrl = await getPaymentStatusRedirectUrl(
            orgSlug,
            message.paymentId,
            {
              tokenType: "Bearer",
              tokenValue:
                sessionStorage.getItem(`${orgSlug}_auth_token`) ||
                userData.auth_token ||
                cookies.get(`${orgSlug}_auth_token`),
            },
            setUserData,
            userData,
            isCurrentPayment,
          );
          if (!isCurrentPayment()) {
            this.checkingPayment = false;
            return;
          }
          if (
            redirectUrl === `/${orgSlug}/payment/success` ||
            redirectUrl === `/${orgSlug}/payment/processing`
          ) {
            // Keep the payment ID and checkout context for the return page.
            storePaymentReturnContext(
              {
                ...userData,
                payment_id: message.paymentId,
                ...(context && {
                  in_upgrade: context.inUpgrade,
                  payment_requires_internet: context.paymentRequiresInternet,
                }),
              },
              settings,
              orgSlug,
              context?.deviceMac,
            );
          } else {
            this.checkingPayment = false;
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
    if (isTokenValid && !userData.payment_url) {
      // The status check clears the payment URL before navigating to the result.
      // Redirecting here would skip the success page and its captive portal reconnect.
      if (this.checkingPayment && isAuthenticated !== false) {
        return <Loader />;
      }
      return redirectToStatus();
    }

    // likely somebody opening this page by mistake
    if (isAuthenticated === false) {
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
