import { router } from "expo-router";
import * as Linking from "expo-linking";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { getSupabaseClient } from "../lib/supabase";

function getTokens(url: string) {
  const query = url.split("?")[1]?.split("#")[0] ?? "";
  const hash = url.split("#")[1] ?? "";
  const queryParams = new URLSearchParams(query);
  const params = new URLSearchParams(hash);
  return {
    accessToken: params.get("access_token"),
    refreshToken: params.get("refresh_token"),
    code: queryParams.get("code"),
  };
}

export default function ResetPasswordScreen() {
  const [isLoading, setIsLoading] = useState(true);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    const supabase = getSupabaseClient();

    const establishRecoverySession = async (url?: string | null) => {
      try {
        if (url) {
          const { accessToken, refreshToken, code } = getTokens(url);
          if (accessToken && refreshToken) {
            const { error } = await supabase.auth.setSession({
              access_token: accessToken,
              refresh_token: refreshToken,
            });
            if (error) throw error;
          } else if (code) {
            const { error } = await supabase.auth.exchangeCodeForSession(code);
            if (error) throw error;
          }
        }

        const { data, error } = await supabase.auth.getSession();
        if (error) throw error;
        if (!data.session) {
          throw new Error("This password reset link is invalid or has expired.");
        }
      } catch (error) {
        if (active) {
          setErrorMessage(error instanceof Error ? error.message : "Unable to open the reset link.");
        }
      } finally {
        if (active) setIsLoading(false);
      }
    };

    void Linking.getInitialURL().then(establishRecoverySession);
    const subscription = Linking.addEventListener("url", ({ url }) => {
      void establishRecoverySession(url);
    });
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  const updatePassword = async () => {
    if (password.length < 8) {
      setErrorMessage("Your new password must be at least 8 characters.");
      return;
    }
    if (password !== confirmation) {
      setErrorMessage("The passwords do not match.");
      return;
    }

    setErrorMessage("");
    const { error } = await getSupabaseClient().auth.updateUser({ password });
    if (error) {
      setErrorMessage(error.message);
      return;
    }
    await getSupabaseClient().auth.signOut({ scope: "local" });
    setMessage("Your password has been updated. You can now sign in.");
  };

  if (isLoading) {
    return <ActivityIndicator style={styles.centered} color="#E87B3E" />;
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.card}>
        <Text style={styles.title}>Reset Password</Text>
        {errorMessage ? <Text style={styles.error}>{errorMessage}</Text> : null}
        {message ? <Text style={styles.message}>{message}</Text> : null}
        {!message && !errorMessage ? (
          <>
            <TextInput
              style={styles.input}
              placeholder="New password"
              secureTextEntry
              value={password}
              onChangeText={setPassword}
            />
            <TextInput
              style={styles.input}
              placeholder="Confirm new password"
              secureTextEntry
              value={confirmation}
              onChangeText={setConfirmation}
            />
            <TouchableOpacity style={styles.button} onPress={() => void updatePassword()}>
              <Text style={styles.buttonText}>Update Password</Text>
            </TouchableOpacity>
          </>
        ) : null}
        <TouchableOpacity onPress={() => router.replace("/login" as never)}>
          <Text style={styles.link}>Return to Sign In</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  centered: { flex: 1 },
  container: { flex: 1, justifyContent: "center", padding: 24, backgroundColor: "#FFFFFF" },
  card: { gap: 14 },
  title: { color: "#282C3E", fontSize: 24, fontWeight: "700" },
  input: { borderWidth: 1, borderColor: "#D8DCE6", borderRadius: 8, padding: 14 },
  button: { backgroundColor: "#E87B3E", borderRadius: 8, padding: 14, alignItems: "center" },
  buttonText: { color: "#FFFFFF", fontWeight: "700" },
  link: { color: "#3F4C6B", textAlign: "center", fontWeight: "600" },
  error: { color: "#B42318" },
  message: { color: "#16704A" },
});
