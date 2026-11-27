import { zipSync } from "fflate";
import { describe, expect, test } from "vitest";
import { detectVendor, importIcons } from "./vendor.ts";
import { type FileMap, stripCommonRoot, unzipFiles, ZIP_LIMITS } from "./zip.ts";

const enc = new TextEncoder();
const svg = (n: number) => enc.encode(`<svg viewBox="0 0 ${n} ${n}"><path d="M0 0"/></svg>`);
const files = (paths: string[]): FileMap => new Map(paths.map((p, i) => [p, svg(i + 1)]));

describe("unzipFiles", () => {
  test("unpacks files, nested zips, and skips junk", () => {
    const inner = zipSync({ "b.svg": svg(2) });
    const outer = zipSync({
      "pack/a.svg": svg(1),
      "pack/more.zip": inner,
      "__MACOSX/pack/._a.svg": svg(9),
      "pack/.DS_Store": enc.encode("x"),
    });
    const out = unzipFiles(outer);
    expect([...out.keys()].sort()).toEqual(["pack/a.svg", "pack/more/b.svg"]);
    expect([...stripCommonRoot(out).keys()].sort()).toEqual(["a.svg", "more/b.svg"]);
  });

  test("refuses archives over the file limit", () => {
    const many: Record<string, Uint8Array> = {};
    for (let i = 0; i <= ZIP_LIMITS.files; i++) many[`f${i}.svg`] = new Uint8Array(0);
    expect(() => unzipFiles(zipSync(many))).toThrow(/too large/);
  });
});

describe("vendor import", () => {
  test("detects vendors from file names", () => {
    expect(
      detectVendor(["Architecture-Service-Icons_07312024/Arch_Compute/64/Arch_Amazon-EC2_64.svg"]),
    ).toBe("aws");
    expect(
      detectVendor([
        "Azure_Public_Service_Icons/Icons/compute/10021-icon-service-Virtual-Machine.svg",
      ]),
    ).toBe("azure");
    expect(detectVendor(["Core Products Icons/BigQuery/SVG/BigQuery-512-color.svg"])).toBe("gcp");
    expect(detectVendor(["my/icons/thing.svg"])).toBe("generic");
  });

  test("AWS: one icon per service, SVG nearest 64px, short ids by kind", () => {
    const { manifest, files: out } = importIcons(
      "aws",
      files([
        "Architecture-Service-Icons_07312024/Arch_Compute/16/Arch_Amazon-EC2_16.svg",
        "Architecture-Service-Icons_07312024/Arch_Compute/64/Arch_Amazon-EC2_64.svg",
        "Architecture-Service-Icons_07312024/Arch_Compute/64/Arch_Amazon-EC2_64@5x.png",
        "Architecture-Service-Icons_07312024/Arch_Compute/48/Arch_AWS-Lambda_48.svg",
        "Resource-Icons_07312024/Res_Compute/Res_Amazon-EC2_Instance_48.svg",
        "Resource-Icons_07312024/Res_Compute/Res_Amazon-EC2_Instance_48_Dark.svg",
        "Architecture-Group-Icons_07312024/Virtual-private-cloud-VPC_32.svg",
        "Category-Icons_07312024/Arch-Category_64/Arch-Category_Compute_64.svg",
        "Architecture-Service-Icons_07312024/README.txt",
      ]),
    );
    expect(Object.keys(manifest.icons)).toEqual([
      "category/compute",
      "group/virtual-private-cloud-vpc",
      "resource/ec2-instance",
      "resource/ec2-instance-dark",
      "service/ec2",
      "service/lambda",
    ]);
    expect(manifest.icons["service/ec2"]).toMatchObject({ file: "service/ec2.svg" });
    expect(manifest.icons["service/ec2"]?.tags).toEqual(expect.arrayContaining(["compute", "ec2"]));
    // the 64px SVG was chosen (it was the 2nd file → viewBox 2)
    expect(new TextDecoder().decode(out.get("service/ec2.svg"))).toContain("0 0 2 2");
    expect(manifest.name).toBe("AWS Architecture Icons");
  });

  test("Azure: category/name ids without the numeric prefix", () => {
    const { manifest } = importIcons(
      "azure",
      files([
        "Azure_Public_Service_Icons/Icons/compute/10021-icon-service-Virtual-Machine.svg",
        "Azure_Public_Service_Icons/Icons/ai + machine learning/00028-icon-service-Batch-AI.svg",
      ]),
    );
    expect(Object.keys(manifest.icons)).toEqual([
      "ai-machine-learning/batch-ai",
      "compute/virtual-machine",
    ]);
  });

  test("GCP and generic", () => {
    expect(
      Object.keys(
        importIcons("gcp", files(["Core/BigQuery/SVG/BigQuery-512-color.svg"])).manifest.icons,
      ),
    ).toEqual(["bigquery"]);
    const generic = importIcons(
      "generic",
      files(["brand/svg/Logo Dark.svg", "brand/64/mark_64.png"]),
      "Acme",
    );
    expect(Object.keys(generic.manifest.icons)).toEqual(["brand/logo-dark", "brand/mark"]);
    expect(generic.manifest.name).toBe("Acme");
  });
});
