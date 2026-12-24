"""Tkinter GUI for BIOS-ME Toolkit (ships with Python on Windows)."""
import os
import threading
import webbrowser

try:
    import tkinter as tk
    from tkinter import ttk, filedialog, messagebox, scrolledtext
except Exception as e:  # headless / no Tk
    tk = None
    _IMPORT_ERR = e

from . import APP_NAME, __version__, COPYRIGHT
from .analyzer import Analysis
from . import report as reportmod
from . import compare as comparemod
from . import repair as repairmod
from . import external as externalmod
from . import me_rebuild as rebuildmod
from . import library as librarymod
from . import unlock as unlockmod
from .output import write_new

STATUS_COLORS = {"PASS": "#2e7d32", "WARN": "#b8860b", "FAIL": "#c62828", "INFO": "#1565c0"}


def _read(path):
    with open(path, "rb") as f:
        return f.read()


class App:
    def __init__(self, root):
        self.root = root
        root.title("%s v%s" % (APP_NAME, __version__))
        root.geometry("1024x720")
        self.image_path = None
        self.analysis = None
        self.donor_path = None
        self._build()

    # ------------------------------------------------------------------
    def _build(self):
        top = ttk.Frame(self.root, padding=8)
        top.pack(fill="x")
        ttk.Button(top, text="Open dump…", command=self.open_image).pack(side="left")
        self.lbl = ttk.Label(top, text="No image loaded")
        self.lbl.pack(side="left", padx=12)
        self.badge = tk.Label(top, text="", width=8, fg="white", font=("Segoe UI", 10, "bold"))
        self.badge.pack(side="right")

        self.nb = ttk.Notebook(self.root)
        self.nb.pack(fill="both", expand=True, padx=8, pady=4)

        # Analysis tab
        self.tab_an = ttk.Frame(self.nb)
        self.nb.add(self.tab_an, text="Analyze & Test")
        cols = ("status", "test", "detail")
        self.tree = ttk.Treeview(self.tab_an, columns=cols, show="headings", height=12)
        for c, w in (("status", 70), ("test", 170), ("detail", 720)):
            self.tree.heading(c, text=c.title())
            self.tree.column(c, width=w, anchor="w")
        self.tree.pack(fill="both", expand=True, side="top")
        for st, col in STATUS_COLORS.items():
            self.tree.tag_configure(st, foreground=col)
        info = ttk.Frame(self.tab_an)
        info.pack(fill="x")
        self.meta = ttk.Label(info, text="", font=("Consolas", 9), justify="left")
        self.meta.pack(side="left", padx=4, pady=4)
        btns = ttk.Frame(self.tab_an)
        btns.pack(fill="x", pady=4)
        ttk.Button(btns, text="Save HTML report…", command=self.save_html).pack(side="left")
        ttk.Button(btns, text="Save text report…", command=self.save_text).pack(side="left", padx=6)
        ttk.Button(btns, text="Open full toolkit (offline: Components & Edit, guided repair)…",
                   command=self.open_web).pack(side="right")

        # Partitions tab
        self.tab_part = ttk.Frame(self.nb)
        self.nb.add(self.tab_part, text="Regions & ME")
        self.part_txt = scrolledtext.ScrolledText(self.tab_part, font=("Consolas", 9), wrap="none")
        self.part_txt.pack(fill="both", expand=True)

        # Compare tab
        self.tab_cmp = ttk.Frame(self.nb)
        self.nb.add(self.tab_cmp, text="Compare")
        cf = ttk.Frame(self.tab_cmp)
        cf.pack(fill="x", pady=4)
        ttk.Button(cf, text="Compare with another dump…", command=self.do_compare).pack(side="left")
        ttk.Label(cf, text="(loaded image = A, you pick B)").pack(side="left", padx=8)
        self.cmp_txt = scrolledtext.ScrolledText(self.tab_cmp, font=("Consolas", 9), wrap="word")
        self.cmp_txt.pack(fill="both", expand=True)

        # Repair tab
        self.tab_rep = ttk.Frame(self.nb)
        self.nb.add(self.tab_rep, text="Repair / Unlock")
        rf = ttk.LabelFrame(self.tab_rep, text="Operations (always writes a NEW file; your original is never touched)", padding=8)
        rf.pack(fill="x", padx=4, pady=4)
        ops = [
            ("Fix ME $FPT checksum", "me-checksum"),
            ("Unlock flash descriptor", "unlock-descriptor"),
            ("Soft-disable ME (HAP/AltMeDisable)", "disable-me"),
            ("Clean ME data (MFS/EFFS)", "clean-me"),
            ("me_cleaner (keep FTPR only)", "me-cleaner"),
            ("Clear BIOS/EFI password", "clear-password"),
        ]
        for i, (label, op) in enumerate(ops):
            ttk.Button(rf, text=label, width=34,
                       command=lambda o=op: self.do_repair(o)).grid(row=i // 2, column=i % 2, padx=4, pady=3, sticky="w")
        gf = ttk.LabelFrame(self.tab_rep, text="Guided repair: read check, diagnose, check the stock ME, preview, write a new file, verify",
                            padding=8)
        gf.pack(fill="x", padx=4, pady=4)
        ttk.Button(gf, text="1. Check what needs fixing", command=self.smart_plan).pack(side="left")
        ttk.Button(gf, text="2. Add stock ME file(s)…", command=self.smart_add_me).pack(side="left", padx=6)
        ttk.Button(gf, text="3. Apply the proposed fixes…", command=self.smart_apply).pack(side="left")
        self.smart_me_files = []
        tf = ttk.LabelFrame(self.tab_rep, text="Transplant region from a known-good donor", padding=8)
        tf.pack(fill="x", padx=4, pady=4)
        self.region_var = tk.StringVar(value="ME")
        ttk.Label(tf, text="Region:").pack(side="left")
        ttk.Combobox(tf, textvariable=self.region_var, width=8,
                     values=["ME", "BIOS", "GbE", "PDR", "EC"]).pack(side="left", padx=4)
        ttk.Button(tf, text="Pick donor & transplant…", command=self.do_transplant).pack(side="left", padx=6)
        self.rep_txt = scrolledtext.ScrolledText(self.tab_rep, font=("Consolas", 9), wrap="word", height=14)
        self.rep_txt.pack(fill="both", expand=True, padx=4, pady=4)

        # ME rebuild / download tab
        self.tab_dl = ttk.Frame(self.nb)
        self.nb.add(self.tab_dl, text="ME Rebuild / Download")
        ttk.Label(self.tab_dl, text="Detects your ME version and links to the matching stock firmware to rebuild.",
                  padding=6).pack(anchor="w")
        self.dl_links = ttk.Frame(self.tab_dl)
        self.dl_links.pack(fill="x", padx=8)
        self.dl_txt = scrolledtext.ScrolledText(self.tab_dl, font=("Consolas", 9), wrap="word", height=18)
        self.dl_txt.pack(fill="both", expand=True, padx=4, pady=4)

        # Tools tab
        self.tab_tools = ttk.Frame(self.nb)
        self.nb.add(self.tab_tools, text="External tools")
        ttk.Button(self.tab_tools, text="Detect installed tools", command=self.detect_tools).pack(anchor="w", pady=6, padx=4)
        self.tools_txt = scrolledtext.ScrolledText(self.tab_tools, font=("Consolas", 9), wrap="word")
        self.tools_txt.pack(fill="both", expand=True, padx=4, pady=4)

        self.status = ttk.Label(self.root, text="%s  %s" % (COPYRIGHT, "For firmware you own or are authorised to service."),
                                relief="sunken", anchor="w")
        self.status.pack(fill="x", side="bottom")

    # ------------------------------------------------------------------
    def _set_status(self, msg):
        self.status.config(text=msg)
        self.root.update_idletasks()

    def open_image(self):
        p = filedialog.askopenfilename(
            title="Open SPI / BIOS / ME dump",
            filetypes=[("Firmware dumps", "*.bin *.rom *.fd *.cap *.scap *.fv"), ("All files", "*.*")])
        if not p:
            return
        self._set_status("Analyzing %s…" % os.path.basename(p))
        threading.Thread(target=self._load, args=(p,), daemon=True).start()

    def _load(self, p):
        try:
            data = _read(p)
            an = Analysis(p, data)
        except Exception as e:
            self.root.after(0, lambda: messagebox.showerror("Error", str(e)))
            return
        self.root.after(0, lambda: self._show(p, an))

    def _show(self, p, an):
        self.image_path = p
        self.analysis = an
        self.lbl.config(text="%s  (%s)" % (os.path.basename(p), _human(an.size)))
        self.badge.config(text=an.status, bg=STATUS_COLORS[an.status])
        self.tree.delete(*self.tree.get_children())
        for t in an.tests:
            self.tree.insert("", "end", values=(t.status, t.name, t.detail), tags=(t.status,))
        self.meta.config(text="Kind: %s\nSHA-256: %s\nMD5: %s" % (an.image_kind, an.sha256, an.md5))
        self.part_txt.delete("1.0", "end")
        self.part_txt.insert("end", reportmod.text_report(an))
        dec = unlockmod.try_decode_passwords(an.data, an.passwords)
        if dec:
            self.part_txt.insert("end", "\n\nDECODED PASSWORD ATTEMPTS\n" + "-" * 40 + "\n")
            for f, pw in dec:
                self.part_txt.insert("end", "  [%s %s] -> %s\n" % (f.vendor, f.where, pw))
        self._fill_rebuild(an)
        self._set_status("Loaded. Overall: %s" % an.status)

    def _fill_rebuild(self, an):
        for w in self.dl_links.winfo_children():
            w.destroy()
        plan = rebuildmod.rebuild_plan(an)
        import tkinter as _tk
        for label, url in plan["links"]:
            row = ttk.Frame(self.dl_links)
            row.pack(fill="x", anchor="w")
            link = _tk.Label(row, text=label, fg="#1565c0", cursor="hand2")
            link.pack(side="left")
            link.bind("<Button-1>", lambda e, u=url: webbrowser.open(u))
            ttk.Label(row, text="  " + url, foreground="#777").pack(side="left")
        self.dl_txt.delete("1.0", "end")
        self.dl_txt.insert("end", rebuildmod.text_plan(an))
        self._fill_library(an)

    def _fill_library(self, an):
        try:
            doc = librarymod.load()
            q = librarymod.detect(an, doc) if doc["links"] else None
        except (OSError, ValueError) as e:
            self.dl_txt.insert("end", "\n\nFirmware library: %s\n" % e)
            return
        if not doc["links"]:
            self.dl_txt.insert("end", "\n\nFirmware library: put %s next to the program to see library matches.\n"
                               % librarymod.INDEX_NAME)
            return
        if not q:
            return
        exact, other = librarymod.match(doc, q)
        for title, rows in (("Exact matches", exact), ("Alternatives (check before using)", other[:15])):
            self.dl_txt.insert("end", "\n\nFIRMWARE LIBRARY - %s\n" % title.upper())
            if not rows:
                self.dl_txt.insert("end", "  none\n")
            for r in rows:
                url = r["entry"]["l"]
                self.dl_txt.insert("end", "  " + librarymod.describe(r) + "  ")
                self.dl_txt.window_create("end", window=ttk.Button(
                    self.dl_txt, text="Download", command=lambda u=url: webbrowser.open(u)))
                self.dl_txt.insert("end", "\n")

    def open_web(self):
        """Open the bundled offline web version (same features as www.shubietah.com/biosme.html)."""
        import sys as _sys
        cands = []
        if getattr(_sys, "_MEIPASS", None):
            cands.append(os.path.join(_sys._MEIPASS, "biostool", "biosme_web.html"))
        cands.append(os.path.join(os.path.dirname(os.path.abspath(__file__)), "biosme_web.html"))
        for c in cands:
            if os.path.exists(c):
                # copy out of the onefile temp dir so the browser can keep it open
                import shutil, tempfile
                dst = os.path.join(tempfile.gettempdir(), "Shubietah-BIOS-ME-Toolkit.html")
                shutil.copyfile(c, dst)
                webbrowser.open("file://" + dst)
                self._set_status("Opened the offline toolkit in your browser. Nothing is uploaded.")
                return
        webbrowser.open("https://www.shubietah.com/biosme.html")

    def _need(self):
        if not self.analysis:
            messagebox.showinfo("No image", "Open a dump first.")
            return False
        return True

    def save_html(self):
        if not self._need():
            return
        p = filedialog.asksaveasfilename(defaultextension=".html", filetypes=[("HTML", "*.html")])
        if p:
            try:
                write_new(p, reportmod.html_report(self.analysis).encode("utf-8"), inputs=(self.image_path,))
            except (OSError, ValueError) as error:
                messagebox.showerror("Report not saved", str(error))
                return
            if messagebox.askyesno("Saved", "Report saved. Open in browser?"):
                webbrowser.open("file://" + os.path.abspath(p))

    def save_text(self):
        if not self._need():
            return
        p = filedialog.asksaveasfilename(defaultextension=".txt", filetypes=[("Text", "*.txt")])
        if p:
            try:
                write_new(p, reportmod.text_report(self.analysis).encode("utf-8"), inputs=(self.image_path,))
            except (OSError, ValueError) as error:
                messagebox.showerror("Report not saved", str(error))
                return
            messagebox.showinfo("Saved", "Report saved to %s" % p)

    def do_compare(self):
        if not self._need():
            return
        p = filedialog.askopenfilename(title="Pick image B",
                                       filetypes=[("Firmware", "*.bin *.rom *.fd *.cap"), ("All", "*.*")])
        if not p:
            return
        self._set_status("Comparing…")
        res = comparemod.compare(self.image_path, self.analysis.data, p, _read(p))
        self.cmp_txt.delete("1.0", "end")
        self.cmp_txt.insert("end", reportmod.compare_text(res))
        self.nb.select(self.tab_cmp)
        self._set_status("Compare done.")

    def do_repair(self, op):
        if not self._need():
            return
        fn = {
            "me-checksum": repairmod.fix_me_checksum,
            "unlock-descriptor": repairmod.unlock_descriptor,
            "disable-me": repairmod.disable_me,
            "clean-me": repairmod.clean_me_data,
            "me-cleaner": repairmod.me_cleaner_full,
            "clear-password": repairmod.clear_passwords,
        }[op]
        if op in ("clear-password", "clean-me", "me-cleaner", "disable-me"):
            if not messagebox.askyesno("Confirm", "This modifies firmware for a device you own/service.\n"
                                       "A new file will be written; the original stays intact.\nProceed?"):
                return
        r = fn(self.analysis)
        self._emit_repair(r, op)

    def smart_plan(self):
        if not self._need():
            return
        from . import smart_repair as sr
        P = sr.plan(self.analysis, self.smart_me_files)
        self.rep_txt.insert("end", "\n" + sr.text(P) + "\n")
        self.nb.select(self.tab_rep)
        self.rep_txt.see("end")
        return P

    def smart_add_me(self):
        if not self._need():
            return
        ps = filedialog.askopenfilenames(title="Pick stock ME region file(s)",
                                         filetypes=[("Firmware", "*.bin *.rom"), ("All", "*.*")])
        self.smart_me_files = [(p, _read(p)) for p in ps]
        self.smart_plan()

    def smart_apply(self):
        P = self.smart_plan()
        if not P:
            return
        from . import smart_repair as sr
        if P["stop"] or not P["proposed"]:
            messagebox.showinfo("Guided repair", P["stop"] or "The checks found nothing that needs fixing. "
                                "Optional fixes stay on the buttons above.")
            return
        names = "\n".join("- " + sr.FIXES[f] for f in P["proposed"])
        if not messagebox.askyesno("Confirm", "Apply these fixes to a NEW file?\n\n%s\n\nThe original stays intact." % names):
            return
        res, data = sr.apply(self.analysis, P["proposed"], self.smart_me_files)
        self.rep_txt.insert("end", "\n" + sr.text(res) + "\n")
        self.rep_txt.see("end")
        if data is None:
            return
        out = filedialog.asksaveasfilename(
            title="Save repaired image", defaultextension=".bin",
            initialfile=os.path.splitext(os.path.basename(self.image_path))[0] + ".repaired.bin",
            filetypes=[("Firmware", "*.bin")])
        if out:
            try:
                write_new(out, data, inputs=(self.image_path,) + tuple(p for p, _ in self.smart_me_files))
            except (OSError, ValueError) as error:
                messagebox.showerror("Output not saved", str(error))
                return
            self.rep_txt.insert("end", "    -> written to %s\n    Flash it, then read the chip back and compare "
                                       "(verify-write).\n" % out)
            self.rep_txt.see("end")

    def do_transplant(self):
        if not self._need():
            return
        p = filedialog.askopenfilename(title="Pick donor image",
                                       filetypes=[("Firmware", "*.bin *.rom *.fd"), ("All", "*.*")])
        if not p:
            return
        r = repairmod.transplant_region(self.analysis, self.region_var.get(), _read(p))
        self._emit_repair(r, "transplant-" + self.region_var.get())

    def _emit_repair(self, r, op):
        self.rep_txt.insert("end", "\n>>> %s\n" % op)
        for line in r.log:
            self.rep_txt.insert("end", "    " + line + "\n")
        self.nb.select(self.tab_rep)
        if r.changed:
            out = filedialog.asksaveasfilename(
                title="Save repaired image",
                defaultextension=".bin",
                initialfile=os.path.splitext(os.path.basename(self.image_path))[0] + ".repaired.bin",
                filetypes=[("Firmware", "*.bin")])
            if out:
                try:
                    write_new(out, r.data, inputs=(self.image_path,))
                except (OSError, ValueError) as error:
                    messagebox.showerror("Output not saved", str(error))
                    return
                self.rep_txt.insert("end", "    -> written to %s\n" % out)
                self.rep_txt.insert("end", "    VERIFY before flashing. Keep the original as backup.\n")
        else:
            self.rep_txt.insert("end", "    (no change)\n")
        self.rep_txt.see("end")

    def detect_tools(self):
        self.tools_txt.delete("1.0", "end")
        found = externalmod.find_tools()
        if found:
            self.tools_txt.insert("end", "Detected external tools:\n\n")
            for label, path in found.items():
                self.tools_txt.insert("end", "  %-12s  %s\n" % (label, path))
        else:
            self.tools_txt.insert("end", "No external tools found.\n\nPut them in a 'tools' folder next to the program:\n\n")
            for label, names in externalmod.KNOWN.items():
                self.tools_txt.insert("end", "  %-12s  (%s)\n" % (label, ", ".join(names)))


def _human(n):
    for u in ("B", "KB", "MB", "GB"):
        if n < 1024 or u == "GB":
            return "%d %s" % (n, u) if u == "B" else "%.1f %s" % (n, u)
        n /= 1024.0


def main():
    if tk is None:
        print("Tkinter is not available in this Python. On Windows it ships with the standard "
              "python.org installer. Error: %s" % _IMPORT_ERR)
        return
    root = tk.Tk()
    try:
        ttk.Style().theme_use("clam")
    except Exception:
        pass
    App(root)
    root.mainloop()


if __name__ == "__main__":
    main()
