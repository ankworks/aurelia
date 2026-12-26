#!/usr/bin/env bash
# Runs inside the build container, with helium-linux mounted at /repo.
# Started by tools/ci/helium-linux-stage.sh; AURELIA_MODE is prepare, build or
# final.
set -euxo pipefail

. /repo/scripts/shared.sh
setup_environment

# Helium's release flags ask for an official build (link-time optimisation and
# a profile), which needs more memory and time than a 4-core, 16 GB runner has.
# This build proves the pipeline, so those are turned off and symbols dropped.
runner_gn_args() {
  local args="${_out_dir}/args.gn"
  sed -i -E '/^(is_official_build|symbol_level|blink_symbol_level|v8_symbol_level)[ =]/d' "${args}"
  {
    echo 'is_official_build=false'
    echo 'symbol_level=0'
    echo 'blink_symbol_level=0'
    echo 'v8_symbol_level=0'
  } >> "${args}"
  cat "${args}"
}

case "${AURELIA_MODE}" in
  prepare)
    fetch_sources false false
    apply_patches
    apply_domsub
    helium_substitution
    helium_apply_translations
    helium_version
    helium_resources
    python3 /repo/aurelia-rebrand.py --src "${_src_dir}" --helium "${_main_repo}" \
      --platform /repo --branding /repo/aurelia-branding
    write_gn_args
    runner_gn_args
    fix_tool_downloading
    setup_toolchain
    gn_gen
    ;;
  build | final)
    cd "${_src_dir}"
    export SISO_PATH="${_src_dir}/third_party/siso/cipd/siso"
    set +e
    timeout -k 5m -s INT "${AURELIA_BUILD_SECONDS}s" \
      "${_src_dir}/third_party/depot_tools/autoninja.py" \
      -C out/Default chrome chromedriver
    rc=$?
    set -e
    if [ "${rc}" -eq 124 ] && [ "${AURELIA_MODE}" != final ]; then
      echo "Time limit reached; the next job continues."
      echo "status=running" >> "${GITHUB_OUTPUT}"
      exit 0
    fi
    if [ "${rc}" -eq 0 ] && [ -x "${_out_dir}/helium" ]; then
      echo "status=completed" >> "${GITHUB_OUTPUT}"
    fi
    exit "${rc}"
    ;;
  *)
    echo "unknown AURELIA_MODE: ${AURELIA_MODE}" >&2
    exit 2
    ;;
esac
