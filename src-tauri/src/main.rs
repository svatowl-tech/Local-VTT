#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(target_os = "linux")]
fn read_linux_mem_total_kb() -> Option<u64> {
    let meminfo = std::fs::read_to_string("/proc/meminfo").ok()?;
    for line in meminfo.lines() {
        if let Some(rest) = line.strip_prefix("MemTotal:") {
            let kb_str = rest.split_whitespace().next()?;
            return kb_str.parse::<u64>().ok();
        }
    }
    None
}

#[cfg(target_os = "linux")]
fn detect_linux_cpu_threads() -> usize {
    if let Ok(cpuinfo) = std::fs::read_to_string("/proc/cpuinfo") {
        let count = cpuinfo
            .lines()
            .filter(|line| line.starts_with("processor"))
            .count();
        if count > 0 {
            return count;
        }
    }
    std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(2)
}

#[cfg(target_os = "linux")]
fn configure_linux_webkit_env() {
    // WebKitGTK 2.42+ DMA-BUF renderer commonly hangs X11 / DRM drivers on Debian & MX Linux laptops.
    if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
        std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
    }

    if std::env::var_os("WEBKIT_DISABLE_COMPOSITING_MODE").is_none() {
        let has_safe_flag = std::env::args().any(|arg| {
            arg == "--safe-mode" || arg == "--no-compositing" || arg == "--disable-gpu"
        });
        let software_gl = std::env::var_os("LIBGL_ALWAYS_SOFTWARE")
            .map(|v| v == "1" || v == "true")
            .unwrap_or(false);
        let has_nouveau = std::path::Path::new("/sys/module/nouveau").exists();
        let low_ram = read_linux_mem_total_kb()
            .map(|kb| kb <= 8_500_000)
            .unwrap_or(true);
        let low_cpu = detect_linux_cpu_threads() <= 4;

        if has_safe_flag || software_gl || has_nouveau || low_ram || low_cpu {
            std::env::set_var("WEBKIT_DISABLE_COMPOSITING_MODE", "1");
        }
    }
}

fn main() {
    #[cfg(target_os = "linux")]
    configure_linux_webkit_env();

    aethermap_lib::run();
}

