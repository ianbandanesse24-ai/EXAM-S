# Panduan Membungkus [EXAM'S] Menjadi APK Android dengan Capacitor

Aplikasi `[EXAM'S]` sudah siap dibungkus ke Android menggunakan konfigurasi `capacitor.config.ts`.

## 1. Instalasi Capacitor & Platform Android

Jalankan perintah berikut di folder root proyek:

```bash
npm run build
npm install @capacitor/core @capacitor/cli @capacitor/android
npx cap add android
```

## 2. Mengaktifkan Anti-Screenshot & Screen Recording (`FLAG_SECURE`)

Agar siswa tidak dapat mengambil screenshot maupun merekam layar saat ujian di APK Android:

1. Buka file `android/app/src/main/java/id/exams/app/MainActivity.java` (atau `.kt`).
2. Tambahkan `FLAG_SECURE` dan `FLAG_KEEP_SCREEN_ON` di method `onCreate`:

```java
package id.exams.app;

import android.os.Bundle;
import android.view.WindowManager;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
  @Override
  public void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    // Blokir screenshot & screen recording serta jaga layar tetap menyala
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
  }
}
```

## 3. Sinkronisasi & Build APK

Setiap kali ada pembaruan kode frontend:

```bash
npm run build
npx cap sync android
npx cap open android
```

Di **Android Studio**, pilih **Build → Build Bundle(s) / APK(s) → Build APK(s)** untuk menghasilkan file `.apk` siap distribusi ke perangkat siswa.
