import { Image, StyleSheet } from "react-native";

// Drop your logo file at: assets/images/logo.png
const LOGO_SOURCE = require("../assets/images/logo.png");

export default function LogoMark({ size = 64 }: { size?: number }) {
  return (
    <Image
      source={LOGO_SOURCE}
      style={[styles.logo, { width: size, height: size }]}
      resizeMode="contain"
    />
  );
}

const styles = StyleSheet.create({
  logo: {
    // no extra styling needed — size is passed in via props
  },
});
