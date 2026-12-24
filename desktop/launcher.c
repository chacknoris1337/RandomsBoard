/* «Шахматы: Боевое обновление» для Windows: ставит игру как приложение и открывает её в отдельном окне
 * через Edge (или Chrome). Сама игра — HTML, вшитый в этот exe. Интернет не нужен. */
#define COBJMACROS
#include <windows.h>
#include <shlobj.h>
#include <shlwapi.h>
#include <shellapi.h>
#include <stdio.h>
#include <wchar.h>

#define TITLE L"Шахматы: Боевое обновление"
/* в именах файлов двоеточие запрещено */
#define SHORTCUT L"Шахматы - Боевое обновление"
/* ярлыки под прежним названием убираем при переустановке */
#define OLD_SHORTCUT L"Шахматный фронт"
#define LEN 1024

static void fail(const wchar_t *text) { MessageBoxW(NULL, text, TITLE, MB_ICONERROR); }

static int folder(const KNOWNFOLDERID *id, wchar_t *out) {
    PWSTR path = NULL;
    int ok = SUCCEEDED(SHGetKnownFolderPath(id, KF_FLAG_CREATE, NULL, &path));
    if (ok) wcsncpy(out, path, LEN - 1), out[LEN - 1] = 0;
    CoTaskMemFree(path);
    return ok;
}

static int write_game(const wchar_t *path) {
    HRSRC res = FindResourceW(NULL, MAKEINTRESOURCEW(101), MAKEINTRESOURCEW(10));
    if (!res) return 0;
    DWORD size = SizeofResource(NULL, res), written = 0;
    const void *data = LockResource(LoadResource(NULL, res));
    HANDLE f = CreateFileW(path, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, NULL);
    if (f == INVALID_HANDLE_VALUE) return 0;
    int ok = WriteFile(f, data, size, &written, NULL) && written == size;
    CloseHandle(f);
    return ok;
}

static int shortcut(const KNOWNFOLDERID *where, const wchar_t *target, const wchar_t *dir) {
    wchar_t base[LEN], link[LEN];
    IShellLinkW *shell = NULL;
    IPersistFile *file = NULL;
    int ok = 0;
    if (!folder(where, base)) return 0;
    _snwprintf(link, LEN - 1, L"%ls\\%ls.lnk", base, OLD_SHORTCUT); link[LEN - 1] = 0;
    DeleteFileW(link);
    _snwprintf(link, LEN - 1, L"%ls\\%ls.lnk", base, SHORTCUT);
    link[LEN - 1] = 0;
    if (FAILED(CoCreateInstance(&CLSID_ShellLink, NULL, CLSCTX_INPROC_SERVER, &IID_IShellLinkW, (void **)&shell))) return 0;
    IShellLinkW_SetPath(shell, target);
    IShellLinkW_SetWorkingDirectory(shell, dir);
    IShellLinkW_SetIconLocation(shell, target, 0);
    if (SUCCEEDED(IShellLinkW_QueryInterface(shell, &IID_IPersistFile, (void **)&file))) {
        ok = SUCCEEDED(IPersistFile_Save(file, link, TRUE));
        IPersistFile_Release(file);
    }
    IShellLinkW_Release(shell);
    return ok;
}

static int find_browser(const wchar_t *name, wchar_t *out) {
    wchar_t key[LEN];
    HKEY roots[] = { HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE };
    _snwprintf(key, LEN - 1, L"SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\%ls", name);
    key[LEN - 1] = 0;
    for (int i = 0; i < 2; i++) {
        DWORD size = LEN * sizeof(wchar_t);
        if (RegGetValueW(roots[i], key, NULL, RRF_RT_REG_SZ, NULL, out, &size) == ERROR_SUCCESS && PathFileExistsW(out)) return 1;
    }
    return 0;
}

static void play(const wchar_t *dir, const wchar_t *game) {
    wchar_t browser[LEN], url[LEN * 3], args[LEN * 5];
    DWORD size = LEN * 3;
    if ((find_browser(L"msedge.exe", browser) || find_browser(L"chrome.exe", browser)) && SUCCEEDED(UrlCreateFromPathW(game, url, &size, 0))) {
        /* свой профиль: окно без вкладок, а настройки игры не смешиваются с браузером */
        _snwprintf(args, LEN * 5 - 1, L"--app=\"%ls\" --user-data-dir=\"%ls\\profile\" --no-first-run --no-default-browser-check --start-maximized", url, dir);
        args[LEN * 5 - 1] = 0;
        if ((INT_PTR)ShellExecuteW(NULL, L"open", browser, args, dir, SW_SHOWNORMAL) > 32) return;
    }
    /* ни Edge, ни Chrome — откроем обычным браузером */
    if ((INT_PTR)ShellExecuteW(NULL, L"open", game, NULL, dir, SW_SHOWNORMAL) <= 32) fail(L"Не удалось открыть игру: не найден браузер.");
}

int WINAPI wWinMain(HINSTANCE instance, HINSTANCE prev, PWSTR cmd, int show) {
    wchar_t self[LEN], local[LEN], dir[LEN], app[LEN], game[LEN];
    if (FAILED(CoInitializeEx(NULL, COINIT_APARTMENTTHREADED))) return 1;
    DWORD n = GetModuleFileNameW(NULL, self, LEN);
    if (!n || n >= LEN || !folder(&FOLDERID_LocalAppData, local)) { fail(L"Не удалось найти папку приложений."); return 1; }
    _snwprintf(dir, LEN - 1, L"%ls\\ChessFront", local); dir[LEN - 1] = 0;
    _snwprintf(app, LEN - 1, L"%ls\\ChessFront.exe", dir); app[LEN - 1] = 0;
    _snwprintf(game, LEN - 1, L"%ls\\game.html", dir); game[LEN - 1] = 0;
    CreateDirectoryW(dir, NULL);

    if (_wcsicmp(self, app) != 0) {
        int answer = MessageBoxW(NULL,
            L"Установить «Шахматы: Боевое обновление» на этот компьютер?\n\n"
            L"Да — установить: ярлык появится на рабочем столе и в меню «Пуск».\n"
            L"Нет — просто поиграть без ярлыков.",
            TITLE, MB_YESNOCANCEL | MB_ICONQUESTION);
        if (answer == IDCANCEL) return 0;
        if (answer == IDYES) {
            if (!CopyFileW(self, app, FALSE)) { fail(L"Не удалось установить. Закройте игру и попробуйте ещё раз."); return 1; }
            int desktop = shortcut(&FOLDERID_Desktop, app, dir), menu = shortcut(&FOLDERID_Programs, app, dir);
            if (!desktop && !menu) fail(L"Игра установлена, но ярлыки создать не удалось.");
        }
    }
    if (!write_game(game)) { fail(L"Не удалось записать файлы игры."); return 1; }
    play(dir, game);
    CoUninitialize();
    return 0;
}
