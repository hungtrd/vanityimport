package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func write(t *testing.T, dir, rel, content string) string {
	t.Helper()
	path := filepath.Join(dir, rel)
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}
	return path
}

func TestGenerateHTML(t *testing.T) {
	td := t.TempDir()
	domain := "go.example.com"
	repo := "https://github.com/user/project.git"

	if err := generateHTMLForRepo(domain, repo, "main", td); err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	out := filepath.Join(td, "project", "index.html")
	data, err := os.ReadFile(out)
	if err != nil {
		t.Fatalf("read: %v", err)
	}

	html := string(data)
	for _, want := range []string{
		`meta name="go-import" content="go.example.com/project git https://github.com/user/project"`,
		`https://github.com/user/project/tree/main{/dir}`,
	} {
		if !strings.Contains(html, want) {
			t.Errorf("missing %q in generated HTML:\n%s", want, html)
		}
	}
}

func TestGenerateHTML_InvalidRepo(t *testing.T) {
	if err := generateHTMLForRepo("go.example.com", "invalid", "master", t.TempDir()); err == nil {
		t.Fatal("expected error for invalid repo, got nil")
	}
}

func TestBuildSite_ManifestBranchCatchAllAndCNAME(t *testing.T) {
	td := t.TempDir()
	m := &Manifest{
		Domain: "https://go.hung.rocks/",
		Packages: []PkgEntry{
			{Suffix: "x", Repo: "github.com/hungtrd/gopkg", Branch: "master", CatchAll: true},
			{Suffix: "lazytodo", Repo: "https://github.com/hungtrd/lazytodo/", Branch: "main"},
		},
	}

	if err := buildSite(m, td); err != nil {
		t.Fatalf("buildSite: %v", err)
	}

	// Verify CNAME
	cname, err := os.ReadFile(filepath.Join(td, "CNAME"))
	if err != nil || strings.TrimSpace(string(cname)) != "go.hung.rocks" {
		t.Fatalf("unexpected CNAME: %q (%v)", cname, err)
	}

	// Verify 404.html catch-all for x
	notFound, err := os.ReadFile(filepath.Join(td, "404.html"))
	if err != nil {
		t.Fatalf("read 404.html: %v", err)
	}
	if !strings.Contains(string(notFound), `content="go.hung.rocks/x git https://github.com/hungtrd/gopkg"`) {
		t.Fatalf("unexpected 404.html:\n%s", notFound)
	}

	// Verify lazytodo uses branch=main and normalized repo URL
	lt, err := os.ReadFile(filepath.Join(td, "lazytodo", "index.html"))
	if err != nil {
		t.Fatalf("read lazytodo/index.html: %v", err)
	}
	if !strings.Contains(string(lt), `https://github.com/hungtrd/lazytodo/tree/main{/dir}`) {
		t.Fatalf("unexpected lazytodo/index.html:\n%s", lt)
	}
}

func TestValidateManifest_RejectsBadEntries(t *testing.T) {
	cases := []struct {
		name string
		m    Manifest
	}{
		{"duplicate suffix", Manifest{Domain: "go.hung.rocks", Packages: []PkgEntry{
			{Suffix: "a", Repo: "github.com/u/a"},
			{Suffix: "/a/", Repo: "github.com/u/b"},
		}}},
		{"path traversal suffix", Manifest{Domain: "go.hung.rocks", Packages: []PkgEntry{
			{Suffix: "../escape", Repo: "github.com/u/a"},
		}}},
		{"multiple catch_all", Manifest{Domain: "go.hung.rocks", Packages: []PkgEntry{
			{Suffix: "a", Repo: "github.com/u/a", CatchAll: true},
			{Suffix: "b", Repo: "github.com/u/b", CatchAll: true},
		}}},
	}
	for _, tc := range cases {
		if err := validateManifest(&tc.m); err == nil {
			t.Errorf("%s: expected validation error, got nil", tc.name)
		}
	}
}

func TestRewriteImports_ExactBoundaryAndGoMod(t *testing.T) {
	root := t.TempDir()

	old := "github.com/hungtrd/project"
	newPath := "go.hung.rocks/project"

	write(t, root, "go.mod", "module github.com/hungtrd/project\n\ngo 1.24.2\n")
	write(t, root, "main.go", `package main

import (
	_ "github.com/hungtrd/project"
	_ "github.com/hungtrd/project/foo"
	_ "github.com/hungtrd/project-v2/bar"
)

func main() {}
`)
	vendorPath := write(t, root, "vendor/vendor.go", "package vendor\nimport _ \"github.com/hungtrd/project/bar\"\n")
	hiddenDirPath := write(t, root, ".idea/hidden.go", "package hidden\nimport _ \"github.com/hungtrd/project/baz\"\n")
	dotFilePath := write(t, root, ".ignore.go", "package ignore\nimport _ \"github.com/hungtrd/project/qux\"\n")

	if err := rewriteImports(root, old, newPath); err != nil {
		t.Fatalf("rewrite error: %v", err)
	}

	modData, _ := os.ReadFile(filepath.Join(root, "go.mod"))
	if !strings.Contains(string(modData), "module go.hung.rocks/project") {
		t.Errorf("go.mod module path not rewritten:\n%s", modData)
	}

	data, _ := os.ReadFile(filepath.Join(root, "main.go"))
	src := string(data)
	if !strings.Contains(src, `"go.hung.rocks/project"`) || !strings.Contains(src, `"go.hung.rocks/project/foo"`) {
		t.Errorf("expected exact and subpackage imports rewritten:\n%s", src)
	}
	if !strings.Contains(src, `"github.com/hungtrd/project-v2/bar"`) {
		t.Errorf("sibling repo with shared prefix must NOT be rewritten:\n%s", src)
	}

	for _, untouched := range []string{vendorPath, hiddenDirPath, dotFilePath} {
		raw, _ := os.ReadFile(untouched)
		if strings.Contains(string(raw), newPath) {
			t.Errorf("%s should not have been rewritten", untouched)
		}
	}
}
