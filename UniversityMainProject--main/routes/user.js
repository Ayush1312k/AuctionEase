const express = require("express");
const router = express.Router();
const wrapAsync = require("../utils/wrapAsync");
const passport = require("passport");
const { saveRedirectUrl, isLoggedIn } = require("../middleware.js");
const User = require("../models/user");
const Listing = require("../models/listing");

// GET signup form
router.get("/signup", (req, res) => {
  res.render("users/signup.ejs");
});

router.get("/register", (req, res) => {
  res.redirect("/signup");
});

// POST signup form
router.post(
  "/signup",
  wrapAsync(async (req, res, next) => {
    try {
      const { username, email, password } = req.body;
      const newUser = new User({ email, username });
      const registeredUser = await User.register(newUser, password);

      req.login(registeredUser, (err) => {
        if (err) return next(err);
        req.flash("success", `Welcome ${registeredUser.username}!`);
        res.redirect("/listings");
      });
    } catch (error) {
      req.flash("error", error.message);
      res.redirect("/signup");
    }
  })
);

// GET login form
router.get("/login", (req, res) => {
  res.render("users/login.ejs");
});

// POST login
router.post(
  "/login",
  saveRedirectUrl,
  passport.authenticate("local", {
    failureRedirect: "/login",
    failureFlash: true,
  }),
  (req, res) => {
    req.flash("success", `Welcome back, ${req.user.username}!`);
    const redirectUrl = res.locals.redirectUrl || "/listings";
    res.redirect(redirectUrl);
  }
);

// GET logout
router.get("/logout", (req, res, next) => {
  req.logout((err) => {
    if (err) return next(err);
    req.flash("success", "You have successfully logged out.");
    res.redirect("/listings");
  });
});

// GET Profile
router.get(
  "/profile",
  isLoggedIn,
  wrapAsync(async (req, res) => {
    const myListings = await Listing.find({ owner: req.user._id });
    res.render("users/profile", { user: req.user, myListings });
  })
);

// GET My Bids
router.get(
  "/my-bids",
  isLoggedIn,
  wrapAsync(async (req, res) => {
    const biddedListings = await Listing.find({ "bids.bidder": req.user._id });
    res.render("users/my-bids", { user: req.user, biddedListings });
  })
);

module.exports = router;
