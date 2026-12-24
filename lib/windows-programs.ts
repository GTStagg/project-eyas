/** Programs that come with Windows. Two hosts running one of these says
 *  nothing by itself. */
const BUILT_IN = new Set(
  ("powershell.exe pwsh.exe cmd.exe rundll32.exe regsvr32.exe mshta.exe wscript.exe cscript.exe reg.exe net.exe net1.exe " +
    "wmic.exe schtasks.exe certutil.exe bitsadmin.exe svchost.exe explorer.exe services.exe lsass.exe msiexec.exe sc.exe " +
    "taskkill.exe whoami.exe vssadmin.exe wevtutil.exe wmiprvse.exe conhost.exe dllhost.exe installutil.exe msbuild.exe " +
    "regasm.exe regsvcs.exe forfiles.exe curl.exe tar.exe ntdsutil.exe").split(" "),
);

/** Seeing one of these on two hosts links nothing by itself. */
export const isBuiltIn = (file: string): boolean => BUILT_IN.has(file.toLowerCase());
