import bcrypt from 'bcryptjs';

export const hash = async (password) => {
    try {
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);
        return hashedPassword;
    } catch (error) {
        throw new Error('Error hashing password');
    }
}
export const compare = async (password, hashedPassword) => {
    try {
        const isMatch = await bcrypt.compare(password, hashedPassword);
        return isMatch;
    } catch (error) {
        throw new Error('Error comparing password');
    }
}
// Shown when a member tries to "change" their password to the one they already use.
export const SAME_PASSWORD_MESSAGE = "Your new password must be different from your current password.";
// True only when an account already has a password and the new one matches it.
// Accounts with no password yet (new sign-ups, Teens awaiting activation) are never blocked.
export const isSameAsCurrent = async (newPassword, hashedPassword) => {
    if (!hashedPassword || typeof newPassword !== "string" || !newPassword) return false;
    try { return await bcrypt.compare(newPassword, hashedPassword); } catch { return false; }
}
export default {
    isSameAsCurrent,
    compare,
    hash
}