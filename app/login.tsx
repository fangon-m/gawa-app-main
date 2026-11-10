import { router } from "expo-router";
import LoginScreen from "../components/LoginScreen";

export default function Login() {
  return (
    <LoginScreen
      onBack={() => router.back()}
      onSubmit={({ method, contact, password }) => {
        console.log("Login attempted:", {
          method,
          contact,
          password,
        });
      }}
      onSignUp={() => {
        router.replace("/role-select");
      }}
    />
  );
}