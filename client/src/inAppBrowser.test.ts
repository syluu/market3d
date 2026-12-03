import { expect, it } from "vitest";
import { chromeIntentUrl, detectInAppBrowser } from "./inAppBrowser.ts";

const UA = {
  chromeAndroid: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
  safariIos: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
  chromeIos: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.6478.54 Mobile/15E148 Safari/604.1",
  desktop: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  zaloAndroid: "Mozilla/5.0 (Linux; Android 13; SM-A536E Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/125.0.6422.165 Mobile Safari/537.36 Zalo android/12100668 ZaloTheme/light ZaloLanguage/vn",
  zaloIos: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Zalo iOS/489 ZaloTheme/light ZaloLanguage/vn",
  fbAndroid: "Mozilla/5.0 (Linux; Android 12; SM-G991B Build/SP1A.210812.016; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.179 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/466.0.0.53.73;]",
  fbIos: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/470.0.0.40.97;FBBV/621055052;FBDV/iPhone15,2;FBMD/iPhone;FBSN/iOS;FBSV/17.5;FBSS/3;FBID/phone;FBLC/vi_VN;FBOP/5]",
  messengerIos: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/MessengerForiOS;FBAV/460.0.0.37.106;FBBV/610486567;FBDV/iPhone14,5]",
  messengerAndroid: "Mozilla/5.0 (Linux; Android 13; SM-S908E Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.82 Mobile Safari/537.36 [FB_IAB/Orca-Android;FBAV/455.0.0.40.109;]",
  instagram: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 334.0.4.32.98 (iPhone14,5; iOS 17_5; vi_VN; vi; scale=3.00; 1170x2532; 611224283)",
  line: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/14.9.0",
  wechat: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.49(0x18003129) NetType/WIFI Language/zh_CN",
  genericWv: "Mozilla/5.0 (Linux; Android 11; Redmi Note 9 Build/RP1A.200720.011; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.6099.230 Mobile Safari/537.36",
};

it("trình duyệt thật: không phải webview", () => {
  for (const ua of [UA.chromeAndroid, UA.safariIos, UA.chromeIos, UA.desktop]) expect(detectInAppBrowser(ua)).toBeNull();
});

it("nhận ra từng app và hệ điều hành", () => {
  expect(detectInAppBrowser(UA.zaloAndroid)).toEqual({ app: "Zalo", android: true, ios: false });
  expect(detectInAppBrowser(UA.zaloIos)).toEqual({ app: "Zalo", android: false, ios: true });
  expect(detectInAppBrowser(UA.fbAndroid)?.app).toBe("Facebook");
  expect(detectInAppBrowser(UA.fbIos)?.app).toBe("Facebook");
  expect(detectInAppBrowser(UA.messengerIos)?.app).toBe("Messenger");
  expect(detectInAppBrowser(UA.messengerAndroid)?.app).toBe("Messenger");
  expect(detectInAppBrowser(UA.instagram)?.app).toBe("Instagram");
  expect(detectInAppBrowser(UA.line)?.app).toBe("LINE");
  expect(detectInAppBrowser(UA.wechat)?.app).toBe("WeChat");
  expect(detectInAppBrowser(UA.genericWv)).toMatchObject({ android: true });
});

it("link intent:// mở bằng Chrome, giữ đường dẫn và tham số", () => {
  const u = chromeIntentUrl("https://cho.example.vn/?sap=A03#x");
  expect(u.startsWith("intent://cho.example.vn/?sap=A03#Intent;")).toBe(true);
  expect(u).toContain("scheme=https;");
  expect(u).toContain("package=com.android.chrome;");
  expect(u.endsWith(";end")).toBe(true);
});
