import { router, useLocalSearchParams } from "expo-router";
import SignUpScreen from "../components/SignUpScreen";

export default function SignUpForm() {
  const { role } = useLocalSearchParams<{ role: string }>();

  return (
    <SignUpScreen
      role={role ?? "Client"}
      onBack={() => router.back()}
      onSignIn={() => router.push("/login")}
      onSubmit={({ method, contact, password }) => {
        console.log("Account created:", {
          role: role ?? "Client",
          method,
          contact,
          password,
        });
      }}
    />
  );
}
