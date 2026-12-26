#!/usr/bin/env bash
# One step of the staged Linux build on a GitHub-hosted runner.
#
# A full Chromium build does not fit in one 6-hour job on a 4-core runner, so
# the build runs as a chain of jobs. Each job restores the build tree from an
# artifact, compiles until a time limit, and saves the tree for the next job.
# The platform scripts come from helium-linux at the commit recorded in
# config/upstream_helium.json.
#
# Usage: helium-linux-stage.sh <fetch|image|free-disk|run MODE|export|import|package>
#   MODE is prepare, build or final.
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
config="${repo_root}/config/upstream_helium.json"
platform_dir="${repo_root}/helium-linux"
image="chromium-builder:trixie-slim"
cache_tar="${repo_root}/build-cache.tar.zst"

read_config() {
  node -p "const c=require('${config}'); $1"
}

fetch() {
  local repository commit helium_commit
  repository="$(read_config 'c.linuxPlatform.repository')"
  commit="$(read_config 'c.linuxPlatform.commit')"
  helium_commit="$(read_config 'c.commit')"

  rm -rf "${platform_dir}"
  git init --quiet "${platform_dir}"
  git -C "${platform_dir}" fetch --quiet --depth 1 "${repository}" "${commit}"
  git -C "${platform_dir}" checkout --quiet FETCH_HEAD

  # The platform repository pins its own Helium commit. Aurelia builds the one
  # it vendored, so that commit is checked out in its place.
  local helium_dir="${platform_dir}/helium-chromium"
  rm -rf "${helium_dir}"
  git init --quiet "${helium_dir}"
  git -C "${helium_dir}" fetch --quiet --depth 1 \
    "$(read_config 'c.repository')" "${helium_commit}"
  git -C "${helium_dir}" checkout --quiet FETCH_HEAD

  # What is built must be what the repository vendored and reviewed.
  diff -r "${repo_root}/chromium/upstream/helium/patches" "${helium_dir}/patches"
  diff "${repo_root}/chromium/upstream/helium/flags.gn" "${helium_dir}/flags.gn"

  cp "${repo_root}/tools/ci/helium-linux-entry.sh" "${platform_dir}/aurelia-entry.sh"
  cp "${repo_root}/tools/ci/aurelia-rebrand.py" "${platform_dir}/aurelia-rebrand.py"
  cp "${repo_root}/tools/ci/render_logo.py" "${platform_dir}/render_logo.py"
  cp -r "${repo_root}/chromium/branding" "${platform_dir}/aurelia-branding"
}

build_image() {
  docker build --quiet -t "${image}" \
    --build-arg "UID=$(id -u)" --build-arg "GID=$(id -g)" \
    -f "${platform_dir}/docker/build.Dockerfile" "${platform_dir}/docker"
}

free_disk() {
  sudo rm -rf /usr/local/lib/android /usr/local/.ghcup /usr/lib/jvm \
    /usr/lib/google-cloud-sdk /usr/lib/dotnet /usr/share/swift \
    /opt/hostedtoolcache/CodeQL
  df -h / | tail -1
}

run_stage() {
  local mode="$1"
  local mounts=(-v "${platform_dir}:/repo")
  if [ -n "${GITHUB_OUTPUT:-}" ]; then
    mounts+=(-v "${GITHUB_OUTPUT}:${GITHUB_OUTPUT}")
  fi
  docker run --rm -i -u "$(id -u):$(id -g)" "${mounts[@]}" \
    -e "AURELIA_MODE=${mode}" -e "GITHUB_OUTPUT=${GITHUB_OUTPUT:-/dev/null}" \
    -e "AURELIA_BUILD_SECONDS=${AURELIA_BUILD_SECONDS:-16200}" \
    -e ARCH=x86_64 "${image}" bash /repo/aurelia-entry.sh
  df -h / | tail -1
}

export_cache() {
  rm -rf "${platform_dir}/build/download_cache"
  tar -C "${platform_dir}" -cf - build | zstd -f -T0 -3 -o "${cache_tar}"
  ls -l "${cache_tar}"
}

import_cache() {
  zstd -d -c "${cache_tar}" | tar -xf - -C "${platform_dir}"
  rm "${cache_tar}"
  df -h / | tail -1
}

package() {
  local out="${platform_dir}/build/src/out/Default"
  local name="aurelia-helium-base-linux-x64"
  local stage="${repo_root}/${name}"
  mkdir -p "${stage}/locales"
  local file
  for file in helium chromedriver helium_crashpad_handler \
    chrome_100_percent.pak chrome_200_percent.pak resources.pak icudtl.dat \
    v8_context_snapshot.bin libEGL.so libGLESv2.so libvk_swiftshader.so \
    libvulkan.so.1 vk_swiftshader_icd.json args.gn; do
    cp "${out}/${file}" "${stage}/"
  done
  # The launcher is the only file that can take the new name: the others are
  # looked up by the browser under the names they were built with.
  mv "${stage}/helium" "${stage}/aurelia"
  cp "${out}/locales/"*.pak "${stage}/locales/"
  tar -C "${repo_root}" -cf - "${name}" | zstd -f -T0 -10 -o "${repo_root}/${name}.tar.zst"
  sha256sum "${repo_root}/${name}.tar.zst"
}

case "${1:-}" in
  fetch) fetch ;;
  image) build_image ;;
  free-disk) free_disk ;;
  run) run_stage "${2:?mode}" ;;
  export) export_cache ;;
  import) import_cache ;;
  package) package ;;
  *)
    echo "usage: $0 <fetch|image|free-disk|run MODE|export|import|package>" >&2
    exit 2
    ;;
esac
