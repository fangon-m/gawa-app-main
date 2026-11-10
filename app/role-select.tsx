import { router } from "expo-router";
import RoleSelectScreen from "../components/RoleSelectScreen";

export default function RoleSelect() {
  return (
    <RoleSelectScreen
      onSelectRole={(role) => {
        // TODO: build the actual sign-up form screen per role.
        // For now this just passes the chosen role along as a param.
        router.push({ pathname: "/signup-form", params: { role } });
      }}
      onSignIn={() => {
        // TODO: build the login screen.
        router.push("/login");
      }}
    />
  );
}
