class DateExtension {

    constructor() {
        this.config = { format: 'Y-m-d H:i' };
    }

    Get(args) {

        if (typeof args[0] != 'undefined' && args[0] == 'config:format')
            return this.config.format;

        var format = typeof args[0] != 'undefined' && args[0] != '_' ? args[0] : this.config.format;
        // Unix timestamp in seconds, same as the PHP version. Current time if it's not set.
        const hasTimestamp = !['undefined', 'null', '', '_'].includes(String(args[1]));
        var date = hasTimestamp ? new Date(parseInt(args[1]) * 1000) : new Date();

        return isNaN(date) ? '' : this.FormatString(format, date);
    }

    Set(args, value) {
        var name = typeof args[0] != 'undefined' ? args[0] : '';
        if (typeof this.config[name] != 'undefined') {
            this.config[name] = value;
            return true;
        }
        else return false;
    }

    static Register(ATMFEngine) {
        ATMFEngine.extensions.Register('date', new DateExtension());
    }
                
    FormatString(format, date) {

        format = String(format);
        date = typeof date != 'undefined' ? date : new Date();

        const formatAs = (format) => this.FormatString(format, date);
        const pad = (number, length) => String(number).padStart(length, '0');
        const dayOfYear = (date) => Math.round((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.UTC(date.getFullYear(), 0, 1)) / 86400000);

        // ISO-8601 weeks belong to the year of their Thursday
        const thursday = new Date(date.getFullYear(), date.getMonth(), date.getDate() - (date.getDay() + 6) % 7 + 3);
        const offset = Math.abs(date.getTimezoneOffset());
        const offsetSign = date.getTimezoneOffset() <= 0 ? '+' : '-';

        var formats = {
            a: function (date) {
                return date.getHours() < 12 ? "am" : "pm";
            },
            A: function (date) {
                return date.getHours() < 12 ? "AM" : "PM";
            },
            B: function (date) {
                // Swatch Internet Time is based on UTC+1
                return pad(Math.floor(((date.getUTCHours() + 1) % 24 * 3600 + date.getUTCMinutes() * 60 + date.getUTCSeconds()) / 86.4), 3);
            },
            c: function (date) {
                return formatAs("Y-m-d\\TH:i:sP");
            },
            d: function (date) {
                return (date.getDate() < 10 ? "0" : "") + date.getDate();
            },
            D: function (date) {
                switch (date.getDay()) {
                    case 0:
                        return "Sun";

                    case 1:
                        return "Mon";

                    case 2:
                        return "Tue";

                    case 3:
                        return "Wed";

                    case 4:
                        return "Thu";

                    case 5:
                        return "Fri";

                    case 6:
                        return "Sat";
                }
            },
            e: function (date) {
                return formatAs("O");
            },
            F: function (date) {
                switch (date.getMonth()) {
                    case 0:
                        return "January";

                    case 1:
                        return "February";

                    case 2:
                        return "March";

                    case 3:
                        return "April";

                    case 4:
                        return "May";

                    case 5:
                        return "June";

                    case 6:
                        return "July";

                    case 7:
                        return "August";

                    case 8:
                        return "September";

                    case 9:
                        return "October";

                    case 10:
                        return "November";

                    case 11:
                        return "December";
                }
            },
            g: function (date) {
                return date.getHours() % 12 || 12;
            },
            G: function (date) {
                return date.getHours();
            },
            h: function (date) {
                return pad(date.getHours() % 12 || 12, 2);
            },
            H: function (date) {
                return (date.getHours() < 10 ? "0" : "") + date.getHours();
            },
            i: function (date) {
                return (date.getMinutes() < 10 ? "0" : "") + date.getMinutes();
            },
            I: function (date) {
                return date.getTimezoneOffset() < Math.max(new Date(date.getFullYear(), 0, 1).getTimezoneOffset(), new Date(date.getFullYear(), 6, 1).getTimezoneOffset()) ? 1 : 0;
            },
            j: function (date) {
                return date.getDate();
            },
            l: function (date) {
                switch (date.getDay()) {
                    case 0:
                        return "Sunday";

                    case 1:
                        return "Monday";

                    case 2:
                        return "Tuesday";

                    case 3:
                        return "Wednesday";

                    case 4:
                        return "Thursday";

                    case 5:
                        return "Friday";

                    case 6:
                        return "Saturday";
                }
            },
            L: function (date) {
                return new Date(date.getFullYear(), 1, 29).getMonth() == 1 ? 1 : 0;
            },
            m: function (date) {
                return (date.getMonth() + 1 < 10 ? "0" : "") + (date.getMonth() + 1);
            },
            M: function (date) {
                switch (date.getMonth()) {
                    case 0:
                        return "Jan";

                    case 1:
                        return "Feb";

                    case 2:
                        return "Mar";

                    case 3:
                        return "Apr";

                    case 4:
                        return "May";

                    case 5:
                        return "Jun";

                    case 6:
                        return "Jul";

                    case 7:
                        return "Aug";

                    case 8:
                        return "Sep";

                    case 9:
                        return "Oct";

                    case 10:
                        return "Nov";

                    case 11:
                        return "Dec";
                }
            },
            n: function (date) {
                return date.getMonth() + 1;
            },
            N: function (date) {
                return date.getDay() == 0 ? 7 : date.getDay();
            },
            o: function (date) {
                return thursday.getFullYear();
            },
            O: function (date) {
                return offsetSign + pad(Math.floor(offset / 60), 2) + pad(offset % 60, 2);
            },
            P: function (date) {
                return offsetSign + pad(Math.floor(offset / 60), 2) + ":" + pad(offset % 60, 2);
            },
            r: function (date) {
                return formatAs("D, d M Y H:i:s O");
            },
            s: function (date) {
                return (date.getSeconds() < 10 ? "0" : "") + date.getSeconds();
            },
            S: function (date) {
                switch (date.getDate()) {
                    case 1:
                    case 21:
                    case 31:
                        return "st";

                    case 2:
                    case 22:
                        return "nd";

                    case 3:
                    case 23:
                        return "rd";

                    default:
                        return "th";
                }
            },
            t: function (date) {
                return new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
            },
            T: function (date) {
                // The name of the time zone is in the language of the system, so it may have no Latin capitals
                const abbreviation = String(date).match(/\(([^\)]+)\)$/) || String(date).match(/([A-Z]+) [\d]{4}$/);
                const letters = abbreviation ? abbreviation[1].match(/[A-Z]/g) : null;
                return letters ? letters.join("") : formatAs("P");
            },
            u: function (date) {
                return pad(date.getMilliseconds() * 1000, 6);
            },
            U: function (date) {
                return Math.floor(date.getTime() / 1000);
            },
            w: function (date) {
                return date.getDay();
            },
            W: function (date) {
                return pad(Math.floor(dayOfYear(thursday) / 7) + 1, 2);
            },
            y: function (date) {
                return String(date.getFullYear()).substring(2, 4);
            },
            Y: function (date) {
                return date.getFullYear();
            },
            z: function (date) {
                return dayOfYear(date);
            },
            Z: function (date) {
                return -date.getTimezoneOffset() * 60;
            }
        };

        var
            string = "",
            escaped = false;
        for (var position = 0; position < format.length; position++) {
            if (!escaped && format.substring(position, position + 1) == "\\")
                escaped = true;
            else if (escaped || typeof formats[format.substring(position, position + 1)] == "undefined") {
                string += String(format.substring(position, position + 1));
                escaped = false;
            }
            else
                string += String(formats[format.substring(position, position + 1)](date));
        }
        return string;
    }

    


}

export { DateExtension as default };