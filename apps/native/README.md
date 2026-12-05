# apps/native — Rutamigo para Android e iOS (Capacitor)

La app lleva dentro un export estático de `apps/web` con la zona privada, el onboarding y
el acceso (login, registro, recuperar la contraseña y el callback de auth). Las páginas
públicas se quedan en la web. El build lo hace
[capacitor-next-native-kit](https://github.com/nacholn/capacitor-next-native-kit) (`cnnk`).

```bash
npm run native:web -w native                              # export estático → www/
npm run native:android -w native                          # APK debug
npm run native:ios -w native                              # build de simulador (macOS)
npm run native:release -w native -- --platform android    # APK + AAB firmados
npm run native:release -w native -- --platform ios        # IPA firmado (macOS)
npm run native:assets -w native                           # iconos y splash desde brand/
npm test -w native                                        # cnnk check
```

Los artefactos quedan en `dist/`. Los builds release se lanzan normalmente desde GitHub
Actions (`android-release.yml` e `ios-release.yml`).

Guía completa: [docs/deployment/FEATURE_NATIVE_APPS.md](../../docs/deployment/FEATURE_NATIVE_APPS.md).
