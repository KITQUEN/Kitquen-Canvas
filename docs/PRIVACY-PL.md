# Kitquen Canvas 0.1.16 — prywatność i dane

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

## Multimedia, Grok i połączenia w pokojach

Odtwarzacz czyta pliki lokalnie. Podczas rozmowy z Grokiem aplikacja przesyła do xAI bieżące polecenie, wybrany kontekst i obrazy oraz do 16 wcześniejszych wiadomości. Wysyła parametr store=false. Dostawca stosuje własne warunki przetwarzania danych. Zapisany klucz API chroni systemowe szyfrowanie Electron. Klucz przekazany w środowisku może być dostępny dla procesów potomnych.

Połączenia z kartami dotyczą wszystkich obecnych i przyszłych członków pokoju podczas rozmów w tym pokoju. Odpowiedzi mogą zawierać dane odczytane z udostępnionego okna. Przed wysłaniem sprawdź odbiorców i dostawców modeli.

Logowanie GitHub przez przeglądarkę używa kodu urządzenia. Canvas zapisuje token lokalnie w postaci zaszyfrowanej. Rozłączenie w aplikacji usuwa lokalny wpis. Autoryzację możesz odwołać również na GitHubie. Zewnętrzny program mcp-remote może przechowywać swoje tokeny poza folderem Canvas.

Jednorazowa prośba o odczyt ekranu wymaga wyboru okna lub monitora, jeśli sesja nie ma już udostępnionego celu. Zgoda dotyczy jednego odczytu i nie daje prawa do sterowania. Zrzut lub opis kontrolek trafia do historii rozmowy i wybranego dostawcy. Prośby o dostęp do internetu podlegają ustawieniom zatwierdzania projektu.

Po zamknięciu okna Canvas domyślnie działa w tle. Agenci oraz zaplanowane zadania mogą nadal korzystać z usług i powodować opłaty. Aby zakończyć pracę, wybierz Quit Kitquen Canvas z menu ikony w zasobniku lub włącz pełne zamykanie w Settings → Background.

GitHub MCP używa odrębnej autoryzacji OAuth. Domyślnie żąda dostępu public_repo, opcjonalnie repo, w tym zapisu. Token jest szyfrowany na komputerze i udostępniany uruchomionym klientom Codex i Claude przez środowisko procesu. Włączaj połączenie tylko dla zaufanych sesji. Cofnięcie zgody w GitHubie unieważnia autoryzację. Inne usługi mogą korzystać z lokalnego magazynu mcp-remote.
