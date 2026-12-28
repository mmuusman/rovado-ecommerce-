import type { ComponentType } from "react";
import { Navigate, Route, Routes, useParams } from "react-router-dom";
import { Layout } from "@/components/layout/Layout";
import { part } from "@/lib/part";
import Catalog from "@/pages/Catalog";
import Home from "@/pages/Home";
import NotFound from "@/pages/NotFound";
import Product from "@/pages/Product";
import { AuthProvider } from "@/state/auth";
import { ErrorBoundary } from "./ErrorBoundary";

/** Loads one named page from a shared file. Browsing pages ship with the first download; the rest arrive when needed. */
const page = <K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) =>
  part(async () => ({ default: (await load())[name] }));
const lists = () => import("@/pages/Lists");
const info = () => import("@/pages/Info");
const auth = () => import("@/pages/auth/Auth");
const account = () => import("@/pages/account/Account");
const security = () => import("@/pages/account/Security");
const Cart = part(() => import("@/pages/Cart"));
const Checkout = part(() => import("@/pages/Checkout"));
const Order = part(() => import("@/pages/Order"));
const Track = part(() => import("@/pages/Track"));
const AccountLayout = part(account);
const Addresses = part(() => import("@/pages/account/Addresses"));
const Admin = part(() => import("@/pages/admin/Admin"));
const [Wishlist, Compare, Deals, Categories] = [
  page(lists, "Wishlist"),
  page(lists, "Compare"),
  page(lists, "Deals"),
  page(lists, "Categories"),
];
const [About, Contact, Help, Shipping, Returns] = [
  page(info, "About"),
  page(info, "Contact"),
  page(info, "Help"),
  page(info, "Shipping"),
  page(info, "Returns"),
];
const [Warranty, Payments, PrivacyPolicy, Terms, Cookies, Accessibility] = [
  page(info, "Warranty"),
  page(info, "Payments"),
  page(info, "PrivacyPolicy"),
  page(info, "Terms"),
  page(info, "Cookies"),
  page(info, "Accessibility"),
];
const [Login, Register, ForgotPassword, ResetPassword, AuthCallback] = [
  page(auth, "Login"),
  page(auth, "Register"),
  page(auth, "ForgotPassword"),
  page(auth, "ResetPassword"),
  page(auth, "AuthCallback"),
];
const [Orders, Profile, OldOrderRedirect] = [
  page(account, "Orders"),
  page(account, "Profile"),
  page(account, "OldOrderRedirect"),
];
const [Security, Privacy] = [page(security, "Security"), page(security, "Privacy")];
const Keyed = () => {
  const { slug } = useParams();
  return <Product key={slug} />;
};

export function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <Routes>
          <Route path="/admin/*" element={<Admin />} />
          <Route element={<Layout />}>
            <Route index element={<Home />} />
            <Route path="category/:slug" element={<Catalog />} />
            <Route path="search" element={<Catalog />} />
            <Route path="product/:slug" element={<Keyed />} />
            <Route path="categories" element={<Categories />} />
            <Route path="deals" element={<Deals />} />
            <Route path="wishlist" element={<Wishlist />} />
            <Route path="compare" element={<Compare />} />
            <Route path="cart" element={<Cart />} />
            <Route path="checkout" element={<Checkout />} />
            <Route path="order/:ref" element={<Order />} />
            <Route path="track" element={<Track />} />
            <Route path="login" element={<Login />} />
            <Route path="register" element={<Register />} />
            <Route path="forgot-password" element={<ForgotPassword />} />
            <Route path="reset-password" element={<ResetPassword />} />
            <Route path="auth/callback" element={<AuthCallback />} />
            <Route path="account" element={<AccountLayout />}>
              <Route index element={<Orders />} />
              <Route path="profile" element={<Profile />} />
              <Route path="addresses" element={<Addresses />} />
              <Route path="security" element={<Security />} />
              <Route path="privacy" element={<Privacy />} />
            </Route>
            <Route path="about" element={<About />} />
            <Route path="contact" element={<Contact />} />
            <Route path="help" element={<Help />} />
            <Route path="shipping" element={<Shipping />} />
            <Route path="returns" element={<Returns />} />
            <Route path="warranty" element={<Warranty />} />
            <Route path="payments" element={<Payments />} />
            <Route path="privacy" element={<PrivacyPolicy />} />
            <Route path="terms" element={<Terms />} />
            <Route path="cookies" element={<Cookies />} />
            <Route path="accessibility" element={<Accessibility />} />
            {/* Addresses used by the previous version of the site. */}
            <Route path="category" element={<Navigate to="/categories" replace />} />
            <Route path="cellphones" element={<Navigate to="/category/cellphones" replace />} />
            <Route path="laptops" element={<Navigate to="/category/laptops" replace />} />
            <Route path="product" element={<Navigate to="/search" replace />} />
            <Route path="faq" element={<Navigate to="/help" replace />} />
            <Route path="profile" element={<Navigate to="/account/profile" replace />} />
            <Route path="profile/orders" element={<Navigate to="/account" replace />} />
            <Route path="profile/orders/:id" element={<OldOrderRedirect />} />
            <Route path="profile/address" element={<Navigate to="/account/addresses" replace />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </AuthProvider>
    </ErrorBoundary>
  );
}
