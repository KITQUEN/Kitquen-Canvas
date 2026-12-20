# Kitquen Canvas 0.1.12 — prywatność i dane

Ten dokument opisuje działanie aplikacji desktopowej zbudowanej z kodu [KITQUEN/Kitquen-Canvas](https://github.com/KITQUEN/Kitquen-Canvas). Projekt utrzymuje [KITQUEN](https://github.com/KITQUEN). Ta wersja działa bez konta Canvas. Przycisk Kitquen ID nie uruchamia logowania.

## Co pozostaje na komputerze

Canvas przechowuje m.in. ustawienia, ścieżki ostatnich projektów, układ tablic, rozmowy, pamięć pokoi, notatki i załączniki w profilu aplikacji. Lokalizację znajdziesz w Settings → Data. Graf indeksuje pliki Markdown z projektu i podłączonych katalogów. Fragmenty dokumentów użyte jako kontekst mogą zostać zapisane w rozmowie.

Klucze zapisane w magazynie sekretów integracji są chronione przez systemowy mechanizm Electron safeStorage. Historia rozmów, pliki projektu i zrzuty ekranu mogą zawierać dane wrażliwe. Nie wpisuj haseł ani kluczy w treści poleceń.

## Kiedy dane opuszczają urządzenie

| Funkcja | Co może otrzymać odbiorca |
| --- | --- |
| Agent AI | Wybrany dostawca może otrzymać pytania, historię sesji, załączone obrazy, fragmenty plików, instrukcje i wyniki narzędzi. W Agent Room wiadomości i raporty mogą trafić do kilku dostawców. Ollama używa skonfigurowanego adresu serwera. |
| Zatwierdzanie przez AI | Dodatkowy model wybrany dla projektu otrzymuje zadanie, proponowaną akcję, w tym ewentualny kod, oraz informacje o celu i folderze. Domyślne zatwierdzanie jest ręczne. |
| Web i przeglądarka | DuckDuckGo otrzymuje zapytania wyszukiwania. Odwiedzane witryny widzą połączenia, w tym adres IP, i mogą zapisywać cookies. Karty przeglądarki współdzielą trwały profil. Okna Web agentów korzystają z odrębnych tymczasowych sesji. Tekst stron i wyniki cyklicznych kontroli mogą trafiać do modelu. |
| Screen | Po wybraniu okna lub ekranu i zatwierdzeniu operacji model może otrzymać zrzut lub nazwy i położenie kontrolek. Zrzut monitora może objąć inne aplikacje i powiadomienia. Zasłoń prywatne informacje przed udostępnieniem. |
| Apps, MCP i narzędzia CLI | Wybrane usługi i programy otrzymują dane potrzebne do wykonania poleceń. Mogą mieć dostęp do innych plików, kont i sieci na podstawie własnej konfiguracji. |
| Aktualizacje i modele | Po skonfigurowaniu aktualizacji aplikacja kontaktuje się z GitHubem. Pobieranie modeli głosowych wymaga połączenia z Hugging Face. Instalowanie narzędzi może łączyć się z rejestrami pakietów. |

## Kontrola i usuwanie danych

- Przycisk Revoke kończy udostępnianie ekranu. Wyłączenie AI review przywraca ręczne zatwierdzanie kolejnych akcji Canvas.
- Zamknięcie karty zachowuje rozmowę. W Sessions kliknij prawym przyciskiem i wybierz Delete session, aby usunąć lokalną historię sesji. Wiadomości we wspólnych pokojach, oddzielne załączniki, pliki projektu i dane u dostawcy mogą pozostać.
- Odłączenie katalogu w Grafie pozostawia pliki na dysku. Aby wyczyścić profil, ustal jego ścieżkę w ustawieniach, zamknij Canvas, zabezpiecz potrzebne dane i usuń wyłącznie właściwy katalog profilu. Odinstalowanie programu może pozostawić ten katalog.
- Usuwanie danych po stronie usług zewnętrznych odbywa się według ich zasad. Sprawdź ustawienia i okresy przechowywania u każdego dostawcy przed przesłaniem poufnych materiałów.

## Kontakt i zakres

Pytania dotyczące kodu można zgłosić w [repozytorium projektu](https://github.com/KITQUEN/Kitquen-Canvas/issues). Zgłoszenia są publiczne. Nie dołączaj prywatnych danych, kluczy ani pełnego profilu aplikacji. GitHub opisuje przetwarzanie danych na swojej platformie w [oświadczeniu o prywatności](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement).

Opis dotyczy lokalnej wersji źródłowej. Jeśli organizacja wdraża Canvas, prowadzi własny serwer, zbiera dane lub przyjmuje prywatne zgłoszenia, powinna osobno opisać administratora, kontakt, cele, podstawy, odbiorców, okresy przechowywania oraz sposób realizacji praw użytkowników.
