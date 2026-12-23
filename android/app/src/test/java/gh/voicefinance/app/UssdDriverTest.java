package gh.voicefinance.app;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

public class UssdDriverTest {

    private static UssdDriver.Plan send() {
        UssdDriver.Plan p = new UssdDriver.Plan();
        p.menu.add("Transfer Money");
        p.menu.add("MoMo User");
        p.number = "0551234567";
        p.amount = "5";
        p.reference = "Transport";
        return p;
    }

    @Test
    public void walksTheSendMenuByWordsAndStopsAtThePin() {
        UssdDriver d = new UssdDriver(send());
        assertEquals("REPLY 1", d.next("Welcome\n1) Transfer Money\n2) MoMoPay & Pay Bill\n3) Airtime & Bundles").toString());
        assertEquals("REPLY 1", d.next("Transfer Money\n1. MoMo User\n2. Non MoMo User\n3. Other Networks").toString());
        assertEquals("REPLY 0551234567", d.next("Enter mobile number").toString());
        assertEquals("REPLY 0551234567", d.next("Confirm number").toString());
        assertEquals("REPLY 5", d.next("Enter amount").toString());
        assertEquals("REPLY Transport", d.next("Enter Reference").toString());
        assertEquals("PIN", d.next("Transfer GHS 5.00 to KOFI MENSAH. Enter MM PIN to confirm").toString());
    }

    @Test
    public void choosesByLabelWhateverTheNumber() {
        UssdDriver d = new UssdDriver(send());
        assertEquals("REPLY 4", d.next("1) Airtime\n2) Bills\n4) Transfer Money").toString());
        assertEquals("REPLY 2", d.next("1) Non MoMo User\n2) MoMo User").toString());
    }

    @Test
    public void aMenuOptionNamedPinIsNotThePinQuestion() {
        UssdDriver.Plan p = new UssdDriver.Plan();
        p.menu.add("My Wallet");
        p.menu.add("Check Balance");
        UssdDriver d = new UssdDriver(p);
        assertEquals("REPLY 6", d.next("1) Transfer Money\n6) My Wallet").toString());
        assertEquals("REPLY 1", d.next("My Wallet\n1) Check Balance\n2) Change PIN").toString());
        assertEquals("PIN", d.next("Enter PIN").toString());
    }

    @Test
    public void stopsOnAnUnknownMenuARepeatOrTooManySteps() {
        assertEquals("LOST", new UssdDriver(send()).next("1) Something new\n2) Other").toString());
        UssdDriver d = new UssdDriver(send());
        assertEquals("REPLY 0551234567", d.next("Invalid number. Enter mobile number").toString());
        assertEquals("LOST", d.next("Invalid number. Enter mobile number").toString());
        UssdDriver.Plan p = send();
        p.maxReplies = 1;
        UssdDriver short1 = new UssdDriver(p);
        short1.next("Enter amount");
        assertEquals("LOST", short1.next("Enter mobile number").toString());
    }

    @Test
    public void nothingToFillMeansStop() {
        UssdDriver.Plan p = new UssdDriver.Plan();
        assertEquals("LOST", new UssdDriver(p).next("Enter amount").toString());
        assertEquals("LOST", new UssdDriver(p).next("").toString());
    }

    @Test
    public void saysWhatEachReplyWas() {
        UssdDriver d = new UssdDriver(send());
        UssdDriver.Action a = d.next("1) Transfer Money\n2) Airtime");
        assertEquals("menu", a.what);
        assertEquals("Transfer Money", a.label);
        assertEquals("amount", d.next("Enter amount").what);
    }

    @Test
    public void readsThePinScreenWithoutThePinQuestion() {
        assertEquals("Transfer GHS 2.00 to ZELIA AWINI. Fee GHS 0.00.",
            UssdDriver.withoutPinQuestion("Transfer GHS 2.00 to ZELIA AWINI. Fee GHS 0.00. Enter MM PIN to confirm"));
        assertEquals("Send GHS 5 to KOFI", UssdDriver.withoutPinQuestion("Send GHS 5 to KOFI\nEnter PIN:"));
    }

    @Test
    public void anyPinWordingOrAPasswordBoxStopsIt() {
        for (String screen : new String[] {
            "Enter MM # to confirm",
            "Please enter mm pin",
            "Enter your secret code",
            "Enter passcode",
            "Enter password",
            "Transfer to KOFI MENSAH. Fee is GHS 0.00. Total amount GHS 5.00",
        }) {
            assertEquals(screen, "PIN", new UssdDriver(send()).next(screen).toString());
        }
        // A hidden-text box is the PIN stop whatever the screen says.
        assertEquals("PIN", new UssdDriver(send()).next("Enter amount", true).toString());
    }

    @Test
    public void aFeeAloneIsNotThePinStop() {
        assertEquals("REPLY 5", new UssdDriver(send()).next("Fee is GHS 0.50. Enter amount").toString());
    }

    // ---- guided steps ----

    private static final String MENU = "Airtime & Bundles\n1) Buy Airtime\n2) Buy Data Bundle\n3) Pay Loan\n4) Self\n0) Back";

    @Test
    public void aSpokenNumberPicksThatOption() {
        assertEquals("2", UssdDriver.choiceFor("two", MENU));
        assertEquals("2", UssdDriver.choiceFor("Number 2", MENU));
        assertEquals("3", UssdDriver.choiceFor("option three please", MENU));
        assertEquals("1", UssdDriver.choiceFor("baako", MENU));
        assertEquals("0", UssdDriver.choiceFor("back", MENU));
    }

    @Test
    public void spokenWordsPickTheMatchingOption() {
        assertEquals("1", UssdDriver.choiceFor("airtime", MENU));
        assertEquals("2", UssdDriver.choiceFor("I want data", MENU));
        assertEquals("3", UssdDriver.choiceFor("pay my loan", MENU));
    }

    @Test
    public void unclearOrMissingIsAskedAgain() {
        assertEquals(null, UssdDriver.choiceFor("buy", MENU)); // Buy Airtime or Buy Data: a tie
        assertEquals(null, UssdDriver.choiceFor("nine", MENU)); // not on the screen
        assertEquals(null, UssdDriver.choiceFor("", MENU));
        assertEquals(null, UssdDriver.choiceFor("hello there", MENU));
    }

    @Test
    public void aQuestionTakesTheSpokenDigits() {
        assertEquals("0551234567", UssdDriver.choiceFor("055 123 4567", "Enter mobile number"));
        assertEquals("50", UssdDriver.choiceFor("50 cedis", "Enter amount"));
        assertEquals("12.5", UssdDriver.choiceFor("12.5", "Enter amount"));
        assertEquals(null, UssdDriver.choiceFor("fifty", "Enter amount")); // no digits heard: ask again
    }

    @Test
    public void optionsAreReadInOrder() {
        assertEquals("1, Buy Airtime. 2, Buy Data Bundle. 3, Pay Loan. 4, Self. 0, Back.", UssdDriver.spokenOptions(MENU));
    }

    // ---- said up front: "buy 1GB MTN data" ----------------------------------------------------------

    private static final String TOP = "MTN Data\n1) Data Bundles\n2) Kokrokoo Bundles\n3) Social Media Bundles\n0) Back";
    private static final String SIZES = "Data Bundles\n1) 350MB @ GHS 2\n2) 1GB @ GHS 5\n3) 2.5GB @ GHS 10\n4) 5GB @ GHS 20";

    @Test
    public void wordsSaidUpFrontPickEachMenuWithoutAsking() {
        UssdDriver.Plan plan = new UssdDriver.Plan();
        plan.say.add("data bundles");
        plan.say.add("1GB");
        UssdDriver d = new UssdDriver(plan);
        UssdDriver.Action first = d.next(TOP);
        assertEquals(UssdDriver.Kind.REPLY, first.kind);
        assertEquals("1", first.reply);
        UssdDriver.Action second = d.next(SIZES);
        assertEquals("2", second.reply);
        assertEquals("1GB @ GHS 5", second.label);
    }

    @Test
    public void unclearWordsSaidUpFrontAskInstead() {
        UssdDriver.Plan plan = new UssdDriver.Plan();
        plan.say.add("bundles"); // matches three options equally
        assertEquals(UssdDriver.Kind.LOST, new UssdDriver(plan).next(TOP).kind);
        // A bare position or "next" said before the menu existed means nothing.
        assertEquals(null, UssdDriver.sayChoice("two", SIZES));
        assertEquals(null, UssdDriver.sayChoice("2", SIZES));
        assertEquals(null, UssdDriver.sayChoice("back", TOP));
    }

    @Test
    public void wordsSaidUpFrontNeverPassThePin() {
        UssdDriver.Plan plan = new UssdDriver.Plan();
        plan.say.add("1GB");
        assertEquals(UssdDriver.Kind.PIN, new UssdDriver(plan).next("Buy 1GB for GHS 5. Enter MM PIN").kind);
    }

    @Test
    public void aMenuLabelMatchingTwoOptionsAsksInstead() {
        UssdDriver.Plan plan = new UssdDriver.Plan();
        plan.menu.add("1GB");
        String screen = "Bundles\n1) 1GB @ GHS 5\n2) 1GB Weekly @ GHS 6\n3) 2GB @ GHS 9";
        assertEquals(UssdDriver.Kind.LOST, new UssdDriver(plan).next(screen).kind);
        plan.menu.set(0, "2GB");
        assertEquals("3", new UssdDriver(plan).next(screen).reply);
    }

    @Test public void everydayWaysOfSayingAChoice() {
        String menu = "Airtime & Bundles\n1) Airtime\n2) Internet Bundles\n3) Fixed Broadband";
        org.junit.Assert.assertEquals("1", UssdDriver.choiceFor("go to number one", menu));
        org.junit.Assert.assertEquals("1", UssdDriver.choiceFor("abeg enter 1", menu));
        org.junit.Assert.assertEquals("1", UssdDriver.choiceFor("airtime", menu));
        org.junit.Assert.assertEquals("2", UssdDriver.choiceFor("tap internet bundles now", menu));
    }

    @Test public void menusOnOneLineOrWithoutMarksStillHaveOptions() {
        org.junit.Assert.assertEquals("2", UssdDriver.choiceFor("bundles", "Airtime & Bundles 1)Airtime 2)Internet Bundles 3)Back"));
        org.junit.Assert.assertEquals("1", UssdDriver.choiceFor("airtime", "Choose\n1 Airtime\n2 Bundles"));
    }

}
