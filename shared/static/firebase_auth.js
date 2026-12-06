import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js"
import {
  getAuth,
  onAuthStateChanged,
  signOut,
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js"

// 1. Firebase 초기화
const firebaseConfig = {
  apiKey: "AIzaSyCWIebyvcBiwWchfYGUegHf22c9nlBEOWQ",
  authDomain: "warm-braid-383411.firebaseapp.com",
  projectId: "warm-braid-383411",
  storageBucket: "warm-braid-383411.firebasestorage.app",
  messagingSenderId: "1001293129594",
  appId: "1:1001293129594:web:a579e07714a18ec3b598c3",
}
const app = initializeApp(firebaseConfig)
const auth = getAuth(app)

window.logoutUser = async function () {
  try {
    await signOut(auth)
    const response = await fetch("/logout", {
      method: "POST",
      headers: { "X-CSRF-Token": getCookie("_csrf") },
    })
    if (response.status !== 204) {
      throw new Error(`로그아웃 요청 실패: HTTP ${response.status}`)
    }
    location.reload()
  } catch (err) {
    console.error("로그아웃 실패:", err)
    showError("로그아웃에 실패했습니다.")
  }
}

// 2. onAuthStateChanged로 로그인 / 로그아웃 감지
onAuthStateChanged(auth, (user) => {
  if (user) {
    console.log("✅ 로그인됨:", user)
    Alpine.store("auth").login(user)
    // const el = document.querySelector('[hx-trigger="firebase:authed"]');
    // htmx.trigger(el, 'firebase:authed');
  } else {
    // 로그아웃 상태
    console.log("🚪 로그아웃됨")
    Alpine.store("auth").logout()
    // const el = document.querySelector('[hx-trigger="firebase:unauthed"]');
    // htmx.trigger(el, 'firebase:unauthed');
  }
})

const authRecoveryState = {
  unauthorizedHandled: false,
  reauthInProgress: false,
}

window.isUnauthorizedHandled = function () {
  return authRecoveryState.unauthorizedHandled
}

htmx.on("htmx:afterRequest", (event) => {
  const contentType = (
    event.detail.xhr.getResponseHeader("Content-Type") || ""
  ).toLowerCase()
  if (!contentType.includes("application/json")) {
    return
  }

  const responseData = event.detail.xhr.responseText
  if (responseData === "") {
    return
  }

  const isUnauthorized = event.detail.xhr.status === 401
  if (!isUnauthorized) {
    return
  }

  if (
    authRecoveryState.unauthorizedHandled ||
    authRecoveryState.reauthInProgress
  ) {
    return
  }

  authRecoveryState.unauthorizedHandled = true
  authRecoveryState.reauthInProgress = true

  auth
    .authStateReady()
    .then(() => {
      if (!auth.currentUser) {
        location.href = "/login"
        return
      }

      showInfo("로그인 중...", 1000)

      return auth.currentUser
        .getIdToken(true)
        .then((idToken) => {
          return fetch("/create-session", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-CSRF-Token": getCookie("_csrf"),
            },
            body: JSON.stringify({ token: idToken }),
          })
        })
        .then((response) => {
          if (response.ok) {
            return showInfo("재 로그인 되었습니다.", 1400).then(() => {
              location.reload()
            })
          }
          showError("자동 로그인에 실패했습니다.")
        })
    })
    .catch((err) => {
      console.error("자동 로그인 처리 중 에러:", err)
    })
    .finally(() => {
      authRecoveryState.reauthInProgress = false
    })
})

async function requestPermissionAndGetToken() {
  try {
    if (
      typeof Notification === "undefined" ||
      !("serviceWorker" in navigator)
    ) {
      return
    }

    const { getMessaging, getToken, isSupported } = await import(
      "https://www.gstatic.com/firebasejs/11.0.2/firebase-messaging.js"
    )
    if (!(await isSupported())) {
      return
    }

    const permission = await Notification.requestPermission()
    if (permission !== "granted") {
      return
    }

    const messaging = getMessaging(app)

    const registration = await navigator.serviceWorker.register(
      "/firebase-messaging-sw.js",
    )
    console.log("서비스 워커 등록 완료:", registration)

    const token = await getToken(messaging, {
      vapidKey:
        "BFTAfRBfcOTDygKFWmR1PlFincyIeDa4jC-_6VfLUx-ZvlfBOiM7Wx3VbkpY_jAngZz2MqSsZBp0bpiuRzcJ_G4", // FCM 콘솔에서 발급한 Web Push 인증키
      serviceWorkerRegistration: registration,
    })

    if (token) {
      console.log("FCM 토큰을 발급받았습니다.")
      // 이 토큰을 서버에 저장해두고, 나중에 이걸로 푸시 보냄
      await fetch("save-pushToken", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": getCookie("_csrf"),
        },
        body: JSON.stringify({
          token: token,
        }),
      })
    } else {
      console.log("사용 가능한 FCM 토큰이 없습니다.")
    }
  } catch (error) {
    console.error("푸시 알림 권한 또는 토큰 처리 실패:", error)
  }
}

requestPermissionAndGetToken()
